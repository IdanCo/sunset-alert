import { setTimeout } from 'node:timers/promises';
import { deliverDue } from './index.js';

while (true) {
  try {
    await deliverDue(new Date());
  } catch (error) {
    console.error('Local scheduler could not query the Firestore emulator:', error.code ?? 'unknown');
  }
  await setTimeout(60_000);
}
