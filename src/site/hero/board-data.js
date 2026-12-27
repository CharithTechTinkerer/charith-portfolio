// The board, laid out by hand. Two sheets: a wide one (1440 x 900 units) and a tall one for phones
// (390 units wide). One unit is the same on both axes.
//
// Blocks are the eleven projects. Each carries its technologies as pads on its left and right edges,
// labelled inside the block, the way pins are labelled on a chip. `bare` names pads that get no stub,
// because a rail passes close by. A null in a pad list leaves that row empty.
//
// Rails are the technologies several projects share. A rail is a set of traces, each written as a list
// of steps that a pen follows:
//   'block/Pad label'  start on that pad, or finish on it (the pen goes vertical first, then into the pad)
//   '@x,y'             start at a point, or go to it (vertical first, then horizontal)
//   'x120' / 'y300'    run horizontally to x = 120 / vertically to y = 300
//   'd20,-20'          a 45 degree run, relative to where the pen is
//   'k14'              cut the following corners 14 units deep (corners are always cut at 45 degrees)
// A trace that starts or ends on another trace of the same rail is joined to it with a solder dot.
//
// The board ends in an edge connector whose place is only known in the browser, so the Java rail's
// last steps use three measured values: $comb (the height of the bar just above the connector),
// $java (the centre of the wide Java finger) and $top (the top of the fingers).
//
// Every word printed on the board is a project name or one of its technologies. Nothing else is written.

// The connector's twelve fingers, left to right: one per project, and the wide one for Java.
export const FINGERS = [
  'television-streaming', 'onecrm', 'ifs-erp', 'file-storage-migration', 'pearlyq', 'java',
  'hubbed', 'data-retention', 'customer-blocklist', 'dtv679', 'number-pool', 'document-tracking',
];

export const DESKTOP = {
  name: 'desktop',
  size: [1440, 900],
  // The sheet covers the window, centred, but never grows so far that less than `fit` units of its
  // height are in view: the bottom rows and the connector need that much.
  cover: true,
  fit: 810,
  // Where the lens idles, its diameter, and how far it wanders around that point.
  rest: [830, 512],
  lens: 380,
  drift: [12, 8],
  metrics: { top: 38, pitch: 16, bottom: 14, title: 10.5, label: 9, railLabel: 8.5, pad: 3.5, inset: 11, stub: 8, cut: 8, grid: 16, comb: 10 },

  blocks: [
    { id: 'television-streaming', name: 'Television Streaming', x: 96, y: 96, w: 204,
      left: ['Java 17', 'MongoDB', 'Oracle SQL', 'PL/SQL'], right: ['Spring Boot', 'REST APIs', 'SonarQube', 'Angular'] },
    { id: 'onecrm', name: 'OneCRM', x: 336, y: 96, w: 172,
      left: ['Java', 'Spring', 'Oracle'], right: ['TypeScript', 'REST APIs', 'Angular'] },
    { id: 'ifs-erp', name: 'IFS ERP', x: 548, y: 96, w: 160,
      left: ['Java', 'IFS Connect', 'PL/SQL'], right: ['Azure', '.NET'] },
    { id: 'file-storage-migration', name: 'File Storage Migration', x: 772, y: 96, w: 184,
      left: ['Azure', 'PL/SQL'], right: ['Java'] },
    { id: 'data-retention', name: 'Data Retention and Archiving', x: 748, y: 244, w: 228,
      left: ['PL/SQL', 'Spring Boot'], right: ['Java', 'AWS', 'Aurora'] },
    // The largest block, under the lens when the page opens. Its six AWS services share the AWS rail.
    { id: 'pearlyq', name: 'PearlyQ', x: 756, y: 438, w: 200, main: true,
      metrics: { top: 42, pitch: 18, bottom: 16, title: 13, label: 10 },
      left: ['API Gateway', 'Lambda', 'SQS', 'SES', 'DynamoDB', 'Java 21'],
      right: ['S3', 'CloudFront', 'Spring Boot', 'React', 'Docker', 'Playwright'] },
    { id: 'hubbed', name: 'HUBBED', x: 1236, y: 124, w: 192,
      left: ['Java', 'AWS Lambda', 'Step Functions', 'API Gateway', 'Angular'], right: ['RDS', 'EC2', 'ECS', 'WebSocket', 'Spring Boot'] },
    { id: 'number-pool', name: 'Number Pool', x: 96, y: 654, w: 172,
      left: ['MongoDB', 'Spring Boot', 'Java'], right: ['DynamoDB', 'REST APIs'] },
    { id: 'dtv679', name: 'DTV679', x: 316, y: 654, w: 172,
      left: ['Angular', 'Spring Boot', 'Java'], right: ['REST APIs', 'SMS Gateway'] },
    { id: 'customer-blocklist', name: 'Customer Blocklist', x: 528, y: 670, w: 170,
      left: ['Angular', 'Java'], right: ['REST APIs', 'Spring Boot'] },
    { id: 'document-tracking', name: 'Document Tracking', x: 764, y: 692, w: 180,
      left: ['Spring Boot', 'Java'], right: ['REST APIs', 'PostgreSQL'] },
  ],

  // Drawn in this order, so where two rails cross, the later one passes over the earlier one.
  rails: [
    { id: 'azure', name: 'Azure', width: 1.6,
      paths: [['ifs-erp/Azure', 'file-storage-migration/Azure']],
      labels: [[740, 134]] },

    { id: 'angular', name: 'Angular', width: 1.6,
      paths: [
        // From HUBBED behind the portrait, across the board just under the Oracle rail, down the left
        // edge and along the bottom rows to Customer Blocklist. The other three tap into it.
        ['hubbed/Angular', 'x48', 'y610', 'x512', 'customer-blocklist/Angular'],
        ['onecrm/Angular', 'x520', 'y226'],
        ['television-streaming/Angular', 'x310', 'y226'],
        ['@300,610', 'dtv679/Angular'],
      ],
      labels: [[424, 226], [48, 372], [176, 610], [1110, 226]] },

    { id: 'mongodb', name: 'MongoDB', width: 1.6,
      paths: [['television-streaming/MongoDB', 'x36', 'number-pool/MongoDB']],
      labels: [[36, 470]] },

    { id: 'dynamodb', name: 'DynamoDB', width: 1.6,
      paths: [['pearlyq/DynamoDB', 'x724', 'y634', 'x284', 'number-pool/DynamoDB']],
      labels: [[724, 596], [470, 634]] },

    { id: 'aws', name: 'AWS', width: 2,
      paths: [
        // From HUBBED behind the portrait, past Data Retention, then over the top of PearlyQ to a comb
        // on its left edge. A short bar on the right edge picks up the two services printed there.
        ['hubbed/API Gateway', 'x1000', 'y336', 'd-24,24', 'y420', 'x744', 'pearlyq/SES'],
        ['pearlyq/API Gateway', 'x744'],
        ['pearlyq/Lambda', 'x744'],
        ['pearlyq/SQS', 'x744'],
        ['@968,420', 'pearlyq/CloudFront'],
        ['pearlyq/S3', 'x968'],
        ['@1000,298', 'data-retention/AWS'],
        ['hubbed/AWS Lambda', 'x1222', 'y210'],
        ['hubbed/Step Functions', 'x1222'],
      ],
      labels: [[856, 420]] },

    { id: 'oracle', name: 'Oracle and PL/SQL', width: 2,
      paths: [
        ['television-streaming/PL/SQL', 'x80', 'y216', 'x756', 'file-storage-migration/PL/SQL'],
        ['@80,190', 'television-streaming/Oracle SQL'],
        ['@320,216', 'onecrm/Oracle'],
        ['@532,216', 'ifs-erp/PL/SQL'],
        ['@732,216', 'data-retention/PL/SQL'],
      ],
      labels: [[200, 216], [636, 216]] },

    { id: 'java', name: 'Java', width: 3.2, dock: true,
      paths: [
        // The spine: from Data Retention along the top, down the left edge past every row, and into
        // the wide finger of the connector.
        ['data-retention/Java', 'x988', 'k14', 'y72', 'x24', 'y$comb', 'k0', 'x$java', 'y$top'],
        // The bottom bus, from PearlyQ back to the spine.
        ['pearlyq/Java 21', 'x736', 'k14', 'y764', 'x24'],
        ['@80,72', 'television-streaming/Java 17'],
        ['@320,72', 'onecrm/Java'],
        ['@532,72', 'ifs-erp/Java'],
        ['@988,134', 'file-storage-migration/Java'],
        ['@988,198', 'x1188', 'd36,-36', 'hubbed/Java'],
        ['@80,764', 'number-pool/Java'],
        ['@300,764', 'dtv679/Java'],
        ['@512,764', 'customer-blocklist/Java'],
        ['@736,746', 'document-tracking/Java'],
      ],
      labels: [[428, 72], [24, 440], [404, 764], [736, 640]] },
  ],

  // Copper pours: hatched ground areas that fill the quiet parts of the board. [x, y, w, h]
  // The first one lies under the name, so the lens finds a ground plane there rather than bare board.
  pours: [
    [60, 250, 652, 346],
    [772, 340, 168, 50],
    [1366, 268, 56, 300],
    [1366, 596, 56, 280],
  ],
  // Meanders: a fine trace folded back and forth. [x, y, w, h, folds]
  meanders: [[784, 618, 144, 46, 12]],
  // Two-pad footprints for small parts: [x, y, 'h' | 'v']
  parts: [
    [788, 404, 'h'], [810, 404, 'h'], [832, 404, 'h'], [880, 404, 'h'], [902, 404, 'h'], [924, 404, 'h'],
    [788, 600, 'h'], [810, 600, 'h'], [832, 600, 'h'], [880, 600, 'h'], [902, 600, 'h'], [924, 600, 'h'],
    [120, 208, 'h'], [144, 208, 'h'], [376, 192, 'h'], [400, 192, 'h'], [588, 192, 'h'], [612, 192, 'h'],
    [1260, 252, 'h'], [1284, 252, 'h'], [1308, 252, 'h'],
    [120, 642, 'h'], [144, 642, 'h'], [356, 750, 'h'], [380, 750, 'h'], [560, 658, 'h'], [584, 658, 'h'],
    [804, 680, 'h'], [828, 680, 'h'],
  ],
  // Test points (a ring with a dot) and fiducials (a dot in a clear circle).
  testPoints: [
    [796, 365], [820, 365], [844, 365], [868, 365], [892, 365], [916, 365],
    [1394, 300], [1394, 324], [1394, 348], [1394, 372], [1394, 396], [1394, 420], [1394, 444], [1394, 468], [1394, 492], [1394, 516], [1394, 540],
    [1394, 628], [1394, 652], [1394, 676], [1394, 700], [1394, 724], [1394, 748], [1394, 772], [1394, 796], [1394, 820], [1394, 844],
    [1040, 64], [1064, 64], [1088, 64],
  ],
  fiducials: [[60, 40], [1412, 60], [716, 836], [1000, 40]],
  holes: [[24, 24], [1416, 24], [1416, 876]],
};

export const PHONE = {
  name: 'phone',
  // This sheet is as wide as the window and hangs from its top edge. Ten blocks sit in two columns
  // under the name; PearlyQ sits alone below them, where the lens rests. If less than `fit` units of
  // height are in view, the sheet shrinks a little so the lens, the caption and the connector all fit.
  size: [390, 844],
  cover: false,
  fit: 730,
  rest: [118, 514],
  lens: 230,
  drift: [5, 5],
  metrics: { top: 29, pitch: 12, bottom: 8, title: 9.5, label: 8, railLabel: 7.5, pad: 2.8, inset: 9, stub: 6, cut: 5, grid: 13, comb: 9 },

  blocks: [
    { id: 'file-storage-migration', name: 'File Storage Migration', x: 30, y: 54, w: 154,
      left: ['PL/SQL'], right: ['Java', 'Azure'] },
    { id: 'ifs-erp', name: 'IFS ERP', x: 30, y: 110, w: 154, bare: ['IFS Connect', '.NET'],
      left: ['PL/SQL', 'IFS Connect'], right: ['.NET', 'Azure', 'Java'] },
    { id: 'data-retention', name: 'Data Retention and Archiving', title: ['Data Retention', 'and Archiving'], x: 30, y: 178, w: 154, bare: ['Spring Boot'],
      left: ['PL/SQL', 'Spring Boot', 'AWS'], right: ['Java', 'Aurora'] },
    { id: 'hubbed', name: 'HUBBED', x: 30, y: 257.5, w: 154, bare: ['Spring Boot', 'WebSocket', 'RDS', 'EC2', 'ECS'],
      left: ['AWS Lambda', 'Step Functions', 'API Gateway', 'Spring Boot', 'WebSocket'], right: ['Java', 'RDS', 'EC2', 'ECS', 'Angular'] },
    { id: 'customer-blocklist', name: 'Customer Blocklist', x: 30, y: 349.5, w: 154, bare: ['Spring Boot', 'REST APIs'],
      left: ['Spring Boot', 'REST APIs'], right: ['Java', 'Angular'] },

    { id: 'television-streaming', name: 'Television Streaming', x: 212, y: 54, w: 154, bare: ['SonarQube'],
      left: ['Java 17', 'Spring Boot', 'REST APIs', 'Angular'], right: ['Oracle SQL', 'PL/SQL', 'MongoDB', 'SonarQube'] },
    { id: 'onecrm', name: 'OneCRM', x: 212, y: 134, w: 154, bare: ['Spring', 'TypeScript'],
      left: ['Java', 'TypeScript', 'Angular'], right: ['Oracle', 'Spring', 'REST APIs'] },
    { id: 'dtv679', name: 'DTV679', x: 212, y: 202, w: 154, bare: ['Spring Boot'],
      left: ['Java', 'Spring Boot', 'Angular'], right: ['SMS Gateway', 'REST APIs'] },
    { id: 'document-tracking', name: 'Document Tracking', x: 212, y: 270, w: 154,
      left: ['Java', 'Spring Boot'], right: ['REST APIs', 'PostgreSQL'] },
    { id: 'number-pool', name: 'Number Pool', x: 212, y: 326, w: 154, bare: ['Spring Boot'],
      left: ['Java', 'DynamoDB', 'Spring Boot'], right: ['MongoDB', 'REST APIs'] },

    { id: 'pearlyq', name: 'PearlyQ', x: 30, y: 462, w: 154, main: true,
      metrics: { top: 30, pitch: 13, bottom: 9, title: 11 },
      left: ['API Gateway', 'Lambda', 'SQS', 'SES', 'S3', 'CloudFront'],
      right: ['DynamoDB', 'Spring Boot', 'React', 'Docker', 'Playwright', 'Java 21'] },
  ],

  rails: [
    { id: 'azure', name: 'Azure', width: 1.4,
      paths: [['file-storage-migration/Azure', 'x191', 'ifs-erp/Azure']],
      labels: [[191, 123]] },

    { id: 'angular', name: 'Angular', width: 1.4,
      paths: [
        // Down between the two columns: the right column taps in from its left edge, then the rail
        // steps across the Java spine and the left column taps in from its right edge.
        ['television-streaming/Angular', 'x205', 'y271', 'x191', 'customer-blocklist/Angular'],
        ['onecrm/Angular', 'x205'],
        ['dtv679/Angular', 'x205'],
        ['hubbed/Angular', 'x191'],
      ],
      labels: [[191, 312]] },

    { id: 'mongodb', name: 'MongoDB', width: 1.4,
      paths: [['television-streaming/MongoDB', 'x382', 'number-pool/MongoDB']],
      labels: [[382, 262]] },

    { id: 'dynamodb', name: 'DynamoDB', width: 1.4,
      paths: [['number-pool/DynamoDB', 'x205', 'y428', 'd-14,14', 'pearlyq/DynamoDB']],
      labels: [[205, 400]] },

    { id: 'oracle', name: 'Oracle and PL/SQL', width: 1.6,
      paths: [
        // Up the left edge, across the top, down the right edge.
        ['data-retention/PL/SQL', 'x22', 'y46', 'x374', 'onecrm/Oracle'],
        ['file-storage-migration/PL/SQL', 'x22'],
        ['ifs-erp/PL/SQL', 'x22'],
        ['television-streaming/Oracle SQL', 'x374'],
        ['television-streaming/PL/SQL', 'x374'],
      ],
      labels: [[122, 46]] },

    { id: 'aws', name: 'AWS', width: 1.6,
      paths: [
        // Down the left edge: Data Retention, HUBBED, then a comb on PearlyQ's six AWS services.
        ['data-retention/AWS', 'x22', 'pearlyq/CloudFront'],
        ['hubbed/AWS Lambda', 'x22'],
        ['hubbed/Step Functions', 'x22'],
        ['hubbed/API Gateway', 'x22'],
        ['pearlyq/API Gateway', 'x22'],
        ['pearlyq/Lambda', 'x22'],
        ['pearlyq/SQS', 'x22'],
        ['pearlyq/SES', 'x22'],
        ['pearlyq/S3', 'x22'],
      ],
      labels: [[22, 438]] },

    { id: 'java', name: 'Java', width: 2.6, dock: true,
      paths: [
        // A spine between the two columns with a rib to every block, then round under PearlyQ and
        // down the left edge into the wide finger of the connector.
        ['@198,62', 'y590', 'x10', 'y$comb', 'k0', 'x$java', 'y$top'],
        ['@198,83', 'file-storage-migration/Java'],
        ['@198,83', 'television-streaming/Java 17'],
        ['@198,163', 'ifs-erp/Java'],
        ['@198,163', 'onecrm/Java'],
        ['@198,218.5', 'data-retention/Java'],
        ['@198,231', 'dtv679/Java'],
        ['@198,286.5', 'hubbed/Java'],
        ['@198,299', 'document-tracking/Java'],
        ['@198,355', 'number-pool/Java'],
        ['@198,378.5', 'customer-blocklist/Java'],
        ['@198,557', 'pearlyq/Java 21'],
      ],
      labels: [[198, 476], [10, 664]] },
  ],

  pours: [[52, 417, 108, 22], [228, 399, 130, 20]],
  parts: [
    [60, 452, 'h'], [80, 452, 'h'], [134, 452, 'h'], [154, 452, 'h'],
    [60, 578, 'h'], [80, 578, 'h'], [134, 578, 'h'],
  ],
  testPoints: [
    [66, 428], [82, 428], [98, 428], [114, 428], [130, 428], [146, 428],
    [244, 409], [260, 409], [276, 409], [292, 409], [308, 409], [324, 409], [340, 409],
  ],
  fiducials: [],
  holes: [],
  // On a tall window there is open board between PearlyQ and the caption; this fills it.
  tall: {
    from: 812,
    meanders: [[42, 612, 132, 40, 11]],
    pours: [[36, 672, 144, 44]],
    testPoints: [[60, 694], [78, 694], [96, 694], [114, 694], [132, 694], [150, 694]],
  },
};
