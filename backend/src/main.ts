import { env } from './config/env';
import { buildApp } from './app';

buildApp().listen(env.port, env.host, () => {
  console.log(`backend listening on ${env.host}:${env.port} (env=${env.appEnv})`);
});
