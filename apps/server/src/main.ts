import { env } from './config/env';
import { createHost } from './host';

createHost().listen(env.port, env.host, () => {
  console.log(`server listening on ${env.host}:${env.port} (env=${env.appEnv})`);
});
