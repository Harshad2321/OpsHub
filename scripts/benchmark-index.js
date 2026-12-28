const database = db.getSiblingDB('opshub_benchmark');
const collection = database.getCollection(`status_${new ObjectId().toHexString()}`);
const start = new Date('2026-05-08T00:00:00Z');
const stop = new Date('2026-05-09T00:00:00Z');
const filter = { archived: false, completedAt: { $gte: start, $lt: stop } };

function measure() {
  const results = Array.from({ length: 11 }, () =>
    collection.find(filter).explain('executionStats').executionStats);
  return {
    matches: results[0].nReturned,
    documentsExamined: results[0].totalDocsExamined,
    keysExamined: results[0].totalKeysExamined,
    medianMs: results.map(result => result.executionTimeMillis).sort((a, b) => a - b)[5],
  };
}

try {
  for (let offset = 0; offset < 30000; offset += 1000) {
    collection.insertMany(Array.from({ length: 1000 }, (_, index) => {
      const id = offset + index;
      const inRange = id % 500 === 0;
      return {
        archived: id % 10 === 1,
        completedAt: inRange ? start : new Date('2026-05-07T00:00:00Z'),
        title: `Fixture ${id}`,
      };
    }));
  }
  const before = measure();
  collection.createIndex({ archived: 1, completedAt: 1 });
  const after = measure();
  print(JSON.stringify({ fixtures: 30000, before, after }, null, 2));
} finally {
  collection.drop();
}
