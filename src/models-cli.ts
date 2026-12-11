import { createDefaultRouter } from './default-router.ts';

try {
  const models = await createDefaultRouter().listModels();
  console.log('MODEL\tTARGETS');
  for (const model of models) {
    console.log(`${model.id}\t${model.targets}`);
  }
} catch (error) {
  // no-excuse-ok: catch - CLI boundary maps all failures to a nonzero exit.
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
