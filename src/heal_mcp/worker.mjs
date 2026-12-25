import { readFileSync } from 'node:fs';
import { diagnoseFailure, proposeRepair } from './repair.ts';

const { operation, evidence } = JSON.parse(readFileSync(0, 'utf8'));
const tools = new Map([
  ['diagnose_failure', diagnoseFailure],
  ['propose_locator_repair', proposeRepair],
]);
const tool = tools.get(operation);
if (!tool) throw new Error('Unknown repair operation');
process.stdout.write(JSON.stringify(tool(evidence)));
