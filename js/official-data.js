'use strict';

// Official Quaver default mapsets (metadata merged from the local .qua files + official API ratings).
const OFFICIAL_MAPS = [
  {
    id: 563, title: "Princess of Winter", artist: "HyuN", creator: "PianoLuigi", file: "HyuN - Princess Of Winter.qp", modes: [4],
    bpm: 197, lengthMs: 138273, sizeBytes: 4793827,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "PianoLuigi", notes: 122, lns: 0, rating: 0.36 },
      { laneCount: 4, diffName: "Easy", creator: "PianoLuigi", notes: 245, lns: 28, rating: 0.59 },
      { laneCount: 4, diffName: "Novice", creator: "PianoLuigi", notes: 425, lns: 38, rating: 1.91 },
      { laneCount: 4, diffName: "Normal", creator: "PianoLuigi", notes: 730, lns: 30, rating: 4.71 },
      { laneCount: 4, diffName: "Advanced", creator: "PianoLuigi", notes: 973, lns: 60, rating: 11.41 },
      { laneCount: 4, diffName: "Hard", creator: "PianoLuigi", notes: 1113, lns: 46, rating: 13.43 },
      { laneCount: 4, diffName: "Insane", creator: "PianoLuigi", notes: 1398, lns: 103, rating: 19.74 },
      { laneCount: 4, diffName: "Expert", creator: "PianoLuigi", notes: 1820, lns: 132, rating: 27.91 },
    ]
  },
  {
    id: 523, title: "CrossOver", artist: "HyuN feat. LyuU", creator: "Luri", file: "HyuN - CrossOver.qp", modes: [4],
    bpm: 200, lengthMs: 144581, sizeBytes: 7751483,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "foxibun", notes: 231, lns: 22, rating: 0.51 },
      { laneCount: 4, diffName: "Easy", creator: "foxibun", notes: 532, lns: 42, rating: 0.99 },
      { laneCount: 4, diffName: "Normal", creator: "foxibun", notes: 910, lns: 30, rating: 6.23 },
      { laneCount: 4, diffName: "Hard", creator: "foxibun", notes: 1360, lns: 30, rating: 15.21 },
      { laneCount: 4, diffName: "yahweh's Insane", creator: "foxibun", notes: 1679, lns: 97, rating: 23.95 },
      { laneCount: 4, diffName: "Revelation", creator: "foxibun", notes: 2329, lns: 105, rating: 30.34 },
    ]
  },
  {
    id: 536, title: "Csikos Post", artist: "zetoban", creator: "PianoLuigi", file: "zetoban - Csikos Post.qp", modes: [4],
    bpm: 185, lengthMs: 105081, sizeBytes: 2894071,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "PianoLuigi", notes: 167, lns: 0, rating: 0.49 },
      { laneCount: 4, diffName: "Easy", creator: "PianoLuigi", notes: 291, lns: 14, rating: 0.8 },
      { laneCount: 4, diffName: "Normal", creator: "PianoLuigi", notes: 398, lns: 125, rating: 3.84 },
      { laneCount: 4, diffName: "Hard", creator: "PianoLuigi", notes: 892, lns: 54, rating: 10.54 },
      { laneCount: 4, diffName: "Insane", creator: "PianoLuigi", notes: 1264, lns: 85, rating: 19.06 },
      { laneCount: 4, diffName: "Expert", creator: "PianoLuigi", notes: 1762, lns: 140, rating: 28.62 },
    ]
  },
  {
    id: 919, title: "Flowering Night", artist: "zetoban", creator: "PianoLuigi", file: "zetoban - Flowering Night.qp", modes: [4],
    bpm: 175, lengthMs: 158742, sizeBytes: 2650549,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "PianoLuigi", notes: 299, lns: 0, rating: 0.54 },
      { laneCount: 4, diffName: "Easy", creator: "PianoLuigi", notes: 453, lns: 6, rating: 1.23 },
      { laneCount: 4, diffName: "Normal", creator: "PianoLuigi", notes: 839, lns: 18, rating: 3.99 },
      { laneCount: 4, diffName: "Advanced", creator: "PianoLuigi", notes: 1352, lns: 20, rating: 7.37 },
      { laneCount: 4, diffName: "Hard", creator: "PianoLuigi", notes: 1346, lns: 16, rating: 9.28 },
      { laneCount: 4, diffName: "Insane", creator: "PianoLuigi", notes: 1594, lns: 212, rating: 14.09 },
    ]
  },
  {
    id: 923, title: "Fantasy Collision", artist: "Plum", creator: "PianoLuigi", file: "Plum - Fantasy Collision.qp", modes: [4],
    bpm: 180, lengthMs: 146573, sizeBytes: 5532071,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "PianoLuigi", notes: 183, lns: 0, rating: 0.41 },
      { laneCount: 4, diffName: "Easy", creator: "PianoLuigi", notes: 424, lns: 0, rating: 1.48 },
      { laneCount: 4, diffName: "Normal", creator: "PianoLuigi", notes: 677, lns: 1, rating: 3.35 },
      { laneCount: 4, diffName: "Hard", creator: "PianoLuigi", notes: 1035, lns: 5, rating: 11.9 },
    ]
  },
  {
    id: 994, title: "Disorder", artist: "HyuN feat. Yuri", creator: "PianoLuigi", file: "HyuN feat. Yuri - Disorder.qp", modes: [4],
    bpm: 193, lengthMs: 131490, sizeBytes: 7437365,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "PianoLuigi", notes: 236, lns: 4, rating: 0.56 },
      { laneCount: 4, diffName: "Easy", creator: "PianoLuigi", notes: 398, lns: 9, rating: 2.33 },
      { laneCount: 4, diffName: "Normal", creator: "PianoLuigi", notes: 610, lns: 7, rating: 3.98 },
      { laneCount: 4, diffName: "Milky's Hard", creator: "PianoLuigi", notes: 1043, lns: 19, rating: 10.65 },
      { laneCount: 4, diffName: "Milky's Hyper", creator: "PianoLuigi", notes: 1140, lns: 190, rating: 16.25 },
      { laneCount: 4, diffName: "Insane", creator: "PianoLuigi", notes: 1348, lns: 54, rating: 21.75 },
      { laneCount: 4, diffName: "Expert", creator: "PianoLuigi", notes: 1743, lns: 63, rating: 29.05 },
    ]
  },
  {
    id: 21846, title: "Dead Rabbit And Witch's Blood", artist: "Rabbit House", creator: "cementchewer33", file: "Rabbit House - Dead Rabbit And Witch's Blood.qp", modes: [4],
    bpm: 300, lengthMs: 128019, sizeBytes: 4421905,
    charts: [
      { laneCount: 4, diffName: "Beginner", creator: "cementchewer33", notes: 229, lns: 20, rating: 0.58 },
      { laneCount: 4, diffName: "Easy", creator: "cementchewer33", notes: 381, lns: 43, rating: 1.23 },
      { laneCount: 4, diffName: "Normal", creator: "cementchewer33", notes: 531, lns: 65, rating: 3.72 },
      { laneCount: 4, diffName: "Advanced", creator: "cementchewer33", notes: 790, lns: 41, rating: 8.84 },
      { laneCount: 4, diffName: "Hard", creator: "cementchewer33", notes: 1198, lns: 67, rating: 16.4 },
      { laneCount: 4, diffName: "Alyca's Insane", creator: "cementchewer33", notes: 1701, lns: 5, rating: 25.4 },
      { laneCount: 4, diffName: "Expert", creator: "cementchewer33", notes: 1897, lns: 12, rating: 30.35 },
      { laneCount: 4, diffName: "Extreme", creator: "cementchewer33", notes: 2370, lns: 12, rating: 36.06 },
    ]
  },
  {
    id: 9, title: "Have A Party Time!", artist: "Rabbit House", creator: "Quaver", file: "Rabbit House - Have A Party Time!.qp", modes: [4, 7],
    bpm: 205, lengthMs: 131121, sizeBytes: 5696532,
    charts: [
      { laneCount: 4, diffName: "neyoru's 4K Easy", creator: "Quaver", notes: 416, lns: 8, rating: 1.99 },
      { laneCount: 4, diffName: "neyoru's 4K Normal", creator: "Quaver", notes: 769, lns: 30, rating: 5.54 },
      { laneCount: 4, diffName: "neyoru's 4K Hard", creator: "Quaver", notes: 1289, lns: 32, rating: 16.39 },
      { laneCount: 4, diffName: "neyoru's 4K Insane", creator: "Quaver", notes: 1574, lns: 119, rating: 23.54 },
      { laneCount: 4, diffName: "neyoru's 4K Expert", creator: "Quaver", notes: 1960, lns: 266, rating: 30.78 },
      { laneCount: 7, diffName: "anti-'s 7K Party", creator: "Quaver", notes: 3050, lns: 1218, rating: 43.47 },
    ]
  },
  {
    id: 954, title: "vibing oustide the supermarket at 1am", artist: "Lollipop", creator: "yahweh", file: "Lollipop - vibing oustide the supermarket at 1am.qp", modes: [7],
    bpm: 78, lengthMs: 55355, sizeBytes: 2056604,
    charts: [
      { laneCount: 7, diffName: "Beginner", creator: "yahweh", notes: 67, lns: 6, rating: 0.56 },
      { laneCount: 7, diffName: "Easy", creator: "yahweh", notes: 149, lns: 4, rating: 0.94 },
      { laneCount: 7, diffName: "Normal", creator: "yahweh", notes: 235, lns: 107, rating: 1.57 },
      { laneCount: 7, diffName: "late night vibes", creator: "yahweh", notes: 370, lns: 119, rating: 3.83 },
    ]
  },
  {
    id: 922, title: "Stars and Bunnies", artist: "+TEK", creator: "yahweh", file: "+TEK - Stars and Bunnies.qp", modes: [7],
    bpm: 150, lengthMs: 88574, sizeBytes: 4470093,
    charts: [
      { laneCount: 7, diffName: "Beginner", creator: "yahweh", notes: 240, lns: 64, rating: 1.38 },
      { laneCount: 7, diffName: "Easy", creator: "yahweh", notes: 309, lns: 55, rating: 2.44 },
      { laneCount: 7, diffName: "Normal", creator: "yahweh", notes: 516, lns: 36, rating: 4.16 },
      { laneCount: 7, diffName: "Hard", creator: "yahweh", notes: 1000, lns: 0, rating: 7.99 },
      { laneCount: 7, diffName: "Insane", creator: "yahweh", notes: 1428, lns: 0, rating: 25.37 },
      { laneCount: 7, diffName: "Extra", creator: "yahweh", notes: 1951, lns: 0, rating: 31.19 },
    ]
  },
  {
    id: 822, title: "Umami Packed Mountaineering", artist: "zetoban", creator: "yahweh", file: "zetoban - Umami Packed Mountaineering.qp", modes: [7],
    bpm: 155, lengthMs: 127092, sizeBytes: 3843420,
    charts: [
      { laneCount: 7, diffName: "SUPEROMEGAHYPERBEGINNER", creator: "yahweh", notes: 162, lns: 53, rating: 0.68 },
      { laneCount: 7, diffName: "Beginner", creator: "yahweh", notes: 358, lns: 53, rating: 1.16 },
      { laneCount: 7, diffName: "Easy", creator: "yahweh", notes: 480, lns: 65, rating: 3.08 },
      { laneCount: 7, diffName: "Normal", creator: "yahweh", notes: 729, lns: 65, rating: 5.27 },
      { laneCount: 7, diffName: "Hard", creator: "yahweh", notes: 1029, lns: 58, rating: 7.81 },
      { laneCount: 7, diffName: "Hydria's Advanced", creator: "yahweh", notes: 1402, lns: 178, rating: 24.32 },
      { laneCount: 7, diffName: "Insane", creator: "yahweh", notes: 1866, lns: 0, rating: 27.8 },
      { laneCount: 7, diffName: "Ascension", creator: "yahweh", notes: 2087, lns: 0, rating: 28.24 },
      { laneCount: 7, diffName: "Summit", creator: "yahweh", notes: 2873, lns: 0, rating: 33.73 },
    ]
  },
];
