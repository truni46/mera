import { env } from '@mera/config';
import { createHost } from './host';
import { prefetchModelsDevCatalog } from './integrations/ai/modelsDev';

// Warm the public model metadata cache before the first composer load.
prefetchModelsDevCatalog();

createHost().listen(env.port, env.host, () => {
  console.log(`server listening on ${env.host}:${env.port} (env=${env.appEnv})`);
});
