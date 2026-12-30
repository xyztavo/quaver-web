'use strict';

// ============================================================
// GameGPU — WebGPU instanced sprite renderer for the playfield
// ============================================================
// Renders the whole gameplay scene (background, lane glow, notes,
// LN bodies, receptors, particles) with a single instanced pipeline
// and one texture atlas. HUD text stays on the 2D overlay canvas.
// Falls back silently to Canvas 2D when WebGPU is unavailable.

const GameGPU = (() => {
  const INSTANCE_FLOATS = 13; // x,y,w,h, u0,v0,u1,v1, r,g,b,a, mode
  const INSTANCE_STRIDE = INSTANCE_FLOATS * 4; // 52 bytes
  const MSAA_NONE = 1;

  let device = null;
  let context = null;
  let format = null;
  let pipeline = null;
  let sampler = null;
  let uniformBuffer = null;
  let bindGroupLayout = null;
  let spriteBindGroup = null;
  let bgBindGroup = null;
  let bgTexture = null;
  let atlasTexture = null;
  let atlasCanvas = null;
  let instanceBuffer = null;
  let instanceCapacity = 0;
  let instances = new Float32Array(0);
  const uniformData = new Float32Array(4);
  let count = 0;
  let active = false;
  let lost = false;
  let viewW = 1, viewH = 1;
  let whiteUV = [0, 0, 1, 1];
  let lastError = null;

  const SHADER = /* wgsl */ `
    struct Uniforms {
      view : vec2f,
      _pad : vec2f,
    };
    @group(0) @binding(0) var<uniform> u : Uniforms;
    @group(0) @binding(1) var tex : texture_2d<f32>;
    @group(0) @binding(2) var samp : sampler;

    struct VIn {
      @location(0) pos : vec4f,
      @location(1) uv : vec4f,
      @location(2) col : vec4f,
      @location(3) mode : f32,
    };
    struct VOut {
      @builtin(position) clip : vec4f,
      @location(0) uv : vec2f,
      @location(1) col : vec4f,
      @location(2) mode : f32,
    };

    @vertex
    fn vs(in : VIn, @builtin(vertex_index) vi : u32) -> VOut {
      // Triangle-strip quad: (0,0) (1,0) (0,1) (1,1)
      let corner = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u));
      let px = in.pos.xy + corner * in.pos.zw;
      let ndc = vec2f((px.x / u.view.x) * 2.0 - 1.0, 1.0 - (px.y / u.view.y) * 2.0);
      var out : VOut;
      out.clip = vec4f(ndc, 0.0, 1.0);
      out.uv = mix(in.uv.xy, in.uv.zw, corner);
      out.col = in.col;
      out.mode = in.mode;
      return out;
    }

    @fragment
    fn fs(in : VOut) -> @location(0) vec4f {
      let s = textureSampleLevel(tex, samp, in.uv, 0.0);
      let texCol = vec4f(s.rgb * in.col.rgb, s.a * in.col.a);
      // mode 2: lane-glow vertical gradient (top 0 -> middle 0.09 -> bottom 0.26)
      let t = clamp(in.uv.y, 0.0, 1.0);
      var f = 0.0;
      if (t < 0.5) {
        f = 0.09 * (t * 2.0);
      } else {
        f = mix(0.09, 0.26, (t - 0.5) * 2.0);
      }
      let glowCol = vec4f(in.col.rgb, in.col.a * f);
      if (in.mode > 1.5) {
        return glowCol;
      }
      // mode 1: solid colour (particles, held-LN overlay)
      if (in.mode > 0.5) {
        return in.col;
      }
      // mode 0: textured sprite
      return texCol;
    }
  `;

  function isSupported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.gpu);
  }

  async function init(canvas) {
    if (!isSupported()) return false;
    if (active) return true;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) { lastError = 'no adapter'; return false; }
      const dev = await adapter.requestDevice();
      dev.addEventListener('uncapturederror', ev => {
        lastError = ev.error && ev.error.message ? ev.error.message : String(ev.error);
        console.warn('[QuaverWeb] WebGPU error:', lastError);
      });
      const ctx = canvas.getContext('webgpu');
      if (!ctx) { lastError = 'no webgpu context'; return false; }
      const fmt = navigator.gpu.getPreferredCanvasFormat();

      const module = dev.createShaderModule({ code: SHADER });
      const compInfo = await module.getCompilationInfo();
      for (const m of compInfo.messages) {
        console.warn(`[QuaverWeb] WGSL ${m.type} line ${m.lineNum}:${m.linePos} ${m.message}`);
      }
      dev.pushErrorScope('validation');
      bindGroupLayout = dev.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        ],
      });
      pipeline = dev.createRenderPipeline({
        layout: dev.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] }),
        vertex: {
          module,
          entryPoint: 'vs',
          buffers: [{
            arrayStride: INSTANCE_STRIDE,
            stepMode: 'instance',
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x4' },
              { shaderLocation: 1, offset: 16, format: 'float32x4' },
              { shaderLocation: 2, offset: 32, format: 'float32x4' },
              { shaderLocation: 3, offset: 48, format: 'float32' },
            ],
          }],
        },
        fragment: {
          module,
          entryPoint: 'fs',
          targets: [{
            format: fmt,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          }],
        },
        primitive: { topology: 'triangle-strip', cullMode: 'none' },
      });
      const pipeErr = await dev.popErrorScope();
      if (pipeErr) {
        lastError = pipeErr.message;
        console.warn('[QuaverWeb] WebGPU pipeline error:', pipeErr.message);
        return false;
      }
      sampler = dev.createSampler({
        magFilter: 'linear', minFilter: 'linear',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
      });
      uniformBuffer = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device = dev;
      ensureCapacity(2048);

      ctx.configure({ device: dev, format: fmt, alphaMode: 'opaque' });

      context = ctx;
      format = fmt;
      active = true;
      lost = false;
      lastError = null;
      dev.lost.then(info => {
        if (info.reason !== 'destroyed') lost = true;
        active = false;
      });
      return true;
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
      active = false;
      return false;
    }
  }

  function isActive() {
    return active && !lost && Boolean(device && context);
  }

  function getStatus() {
    return { active: isActive(), lost, error: lastError };
  }

  function ensureCapacity(needed) {
    if (needed <= instanceCapacity) return;
    let cap = Math.max(256, instanceCapacity || 256);
    while (cap < needed) cap *= 2;
    const arr = new Float32Array(cap * INSTANCE_FLOATS);
    if (instances.length) arr.set(instances.subarray(0, count * INSTANCE_FLOATS));
    instances = arr;
    instanceCapacity = cap;
    if (device) {
      if (instanceBuffer) { try { instanceBuffer.destroy(); } catch (e) { /* ok */ } }
      instanceBuffer = device.createBuffer({
        size: cap * INSTANCE_STRIDE,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
  }

  function makeTexture(width, height, usage) {
    return device.createTexture({
      size: [Math.max(1, width), Math.max(1, height), 1],
      format: 'rgba8unorm',
      usage,
    });
  }

  function uploadCanvasToTexture(canvas, width, height) {
    const tex = makeTexture(width, height,
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT);
    device.queue.copyExternalImageToTexture(
      { source: canvas, flipY: false },
      { texture: tex, premultipliedAlpha: false },
      [Math.max(1, width), Math.max(1, height)]
    );
    return tex;
  }

  function bindGroupFor(texture) {
    return device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: texture.createView() },
        { binding: 2, resource: sampler },
      ],
    });
  }

  function uploadBackground(canvas) {
    if (!device) return;
    const w = canvas.width, h = canvas.height;
    if (w < 1 || h < 1) return;
    try {
      const tex = uploadCanvasToTexture(canvas, w, h);
      if (bgTexture) { try { bgTexture.destroy(); } catch (e) { /* ok */ } }
      bgTexture = tex;
      bgBindGroup = bindGroupFor(tex);
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
    }
  }

  // Packs every cached sprite canvas into one atlas texture and records UVs on the sprite objects.
  function uploadSprites(laneSprites) {
    if (!device) return;
    try {
      const pad = 2;
      const items = [];
      const kinds = ['head', 'tail', 'body', 'recUp', 'recDown'];
      for (const kind of kinds) {
        const arr = laneSprites[kind] || [];
        for (const sp of arr) {
          if (sp && sp.canvas && !items.includes(sp)) items.push(sp);
        }
      }
      const white = { canvas: null, w: 4, h: 4 };
      items.push(white);

      let maxW = 0;
      for (const sp of items) maxW = Math.max(maxW, sp.canvas ? sp.canvas.width : 4);
      let atlasW = 1024;
      while (atlasW < maxW + pad * 2) atlasW *= 2;

      let x = pad, y = pad, rowH = 0;
      const placements = [];
      for (const sp of items) {
        const cw = sp.canvas ? sp.canvas.width : 4;
        const ch = sp.canvas ? sp.canvas.height : 4;
        if (x + cw + pad > atlasW) { x = pad; y += rowH + pad; rowH = 0; }
        placements.push({ sp, x, y, cw, ch });
        x += cw + pad;
        rowH = Math.max(rowH, ch);
      }
      let atlasH = 256;
      while (atlasH < y + rowH + pad) atlasH *= 2;

      if (!atlasCanvas) atlasCanvas = document.createElement('canvas');
      atlasCanvas.width = atlasW;
      atlasCanvas.height = atlasH;
      const ac = atlasCanvas.getContext('2d');
      ac.clearRect(0, 0, atlasW, atlasH);
      ac.imageSmoothingEnabled = false;

      for (const p of placements) {
        if (p.sp.canvas) {
          ac.drawImage(p.sp.canvas, p.x, p.y);
          p.sp.uv = [
            p.x / atlasW, p.y / atlasH,
            (p.x + p.cw) / atlasW, (p.y + p.ch) / atlasH,
          ];
        } else {
          ac.fillStyle = '#ffffff';
          ac.fillRect(p.x, p.y, p.cw, p.ch);
          whiteUV = [
            (p.x + 0.5) / atlasW, (p.y + 0.5) / atlasH,
            (p.x + p.cw - 0.5) / atlasW, (p.y + p.ch - 0.5) / atlasH,
          ];
        }
      }

      const tex = uploadCanvasToTexture(atlasCanvas, atlasW, atlasH);
      if (atlasTexture) { try { atlasTexture.destroy(); } catch (e) { /* ok */ } }
      atlasTexture = tex;
      spriteBindGroup = bindGroupFor(tex);
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
    }
  }

  function pushInstance(fx, fy, fw, fh, u0, v0, u1, v1, r, g, b, a, mode) {
    ensureCapacity(count + 1);
    const o = count * INSTANCE_FLOATS;
    const d = instances;
    d[o] = fx; d[o + 1] = fy; d[o + 2] = fw; d[o + 3] = fh;
    d[o + 4] = u0; d[o + 5] = v0; d[o + 6] = u1; d[o + 7] = v1;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = a; d[o + 12] = mode;
    count++;
  }

  function beginFrame(w, h) {
    if (!isActive()) return;
    viewW = Math.max(1, w);
    viewH = Math.max(1, h);
    count = 0;
    uniformData[0] = viewW;
    uniformData[1] = viewH;
    uniformData[2] = 0;
    uniformData[3] = 0;
    device.queue.writeBuffer(uniformBuffer, 0, uniformData);
    // Background quad is always instance 0.
    pushInstance(0, 0, viewW, viewH, 0, 0, 1, 1, 1, 1, 1, 1, 0);
  }

  function pushSprite(sp, x, y, w, h, alpha) {
    if (!sp || !sp.uv) return;
    const uv = sp.uv;
    pushInstance(x, y, w, h, uv[0], uv[1], uv[2], uv[3], 1, 1, 1, alpha === undefined ? 1 : alpha, 0);
  }

  function pushSolid(r, g, b, x, y, w, h, alpha) {
    pushInstance(x, y, w, h, whiteUV[0], whiteUV[1], whiteUV[2], whiteUV[3], r, g, b, alpha, 1);
  }

  function pushGlow(r, g, b, x, y, w, h, strength) {
    pushInstance(x, y, w, h, 0, 0, 1, 1, r, g, b, strength, 2);
  }

  function endFrame() {
    if (!isActive()) return;
    let textureView;
    try {
      const current = context.getCurrentTexture();
      if (!current) return;
      textureView = current.createView();
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
      return;
    }
    if (count > 1) {
      device.queue.writeBuffer(instanceBuffer, 0, instances.buffer, 0, count * INSTANCE_FLOATS * 4);
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: textureView,
        clearValue: { r: 0.07, g: 0.07, b: 0.07, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0, instanceBuffer);
    if (bgBindGroup) {
      pass.setBindGroup(0, bgBindGroup);
      pass.draw(4, 1, 0, 0);
    }
    if (spriteBindGroup && count > 1) {
      pass.setBindGroup(0, spriteBindGroup);
      pass.draw(4, count - 1, 0, 1);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  return {
    isSupported, init, isActive, getStatus,
    uploadBackground, uploadSprites,
    beginFrame, endFrame,
    pushSprite, pushSolid, pushGlow,
  };
})();
