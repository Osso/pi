import assert from "node:assert/strict";
import { loadSkillsFromDir } from "../../src/core/skills.ts";

function measureMemoryAfterGc(): number {
	assert.ok(global.gc, "Node must run with --expose-gc");
	global.gc();
	global.gc();
	global.gc();
	const { heapUsed, external } = process.memoryUsage();
	return heapUsed + external;
}

const dir = process.argv[2];
const loadCount = Number(process.argv[3]);
assert.ok(dir);
const retained = Array.from({ length: loadCount }, () => loadSkillsFromDir({ dir, source: "test" }));
const heldBytes = measureMemoryAfterGc();

for (const { skills, diagnostics } of retained) {
	assert.deepEqual(diagnostics, []);
	assert.equal(skills.length, 1);
	assert.equal(skills[0]?.name, "retained-skill-metadata");
	assert.equal(skills[0]?.description, "Description for the retained skill metadata test.");
}

retained.length = 0;
const releasedBytes = measureMemoryAfterGc();
console.log(heldBytes - releasedBytes);
