import { createInterface } from 'node:readline';
import { diagnoseFailure, proposeRepair } from './repair.ts';

const tools = new Map([
  ['diagnose_failure', diagnoseFailure],
  ['propose_locator_repair', proposeRepair],
]);
for await (const line of createInterface({ input: process.stdin })) {
  let id;
  try {
    const request = JSON.parse(line);
    id = request.id;
    const { operation, evidence } = request;
    const tool = tools.get(operation);
    if (!tool) throw new Error('Unknown repair operation');
    process.stdout.write(JSON.stringify({ id, result: tool(evidence) }) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ id, error: error instanceof Error ? error.message : 'Worker error' }) + '\n');
  }
}
