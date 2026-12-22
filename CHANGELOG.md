# Changelog

## [0.4.0](https://github.com/truni46/mera/compare/v0.3.0...v0.4.0) (2026-12-22)

### Features

* **admin:** add admin console and shared agent management ([08fbbf1](https://github.com/truni46/mera/commit/08fbbf16bd36b47d9ba6dae6a67edc1dfea57cf1))
* **chat:** add /compact command with summary divider ([ecb8e7e](https://github.com/truni46/mera/commit/ecb8e7eca516f2d9148c7e5163da63bfefff7fe0))

### Bug Fixes

* **connectors:** preserve provider error details on HTTP failures ([cad3c9d](https://github.com/truni46/mera/commit/cad3c9dae7404e990b781478b4815afcb44a38df))
* **models:** filter retired models and refine reasoning picker ([e73018e](https://github.com/truni46/mera/commit/e73018ec29b27e6300a8443543419266fec82ad2))
* **models:** show Gemini thought summaries via thinking_config ([755aae4](https://github.com/truni46/mera/commit/755aae4159193de93393d4fb3ca1a72b68f78bfe))

## [0.3.0](https://github.com/truni46/mera/compare/v0.2.0...v0.3.0) (2026-12-22)

### Features

* **agent:** wire tool runtime, approval flow, and background jobs ([73fe23a](https://github.com/truni46/mera/commit/73fe23ae31b3fef20bf444892fe79e38b21096c3))
* **connectors:** add native OAuth connectors and MCP client ([c6eaf4f](https://github.com/truni46/mera/commit/c6eaf4f9622c6d4f928acb06d3541b31ff7a5cda))
* **marketplace:** add MCP registry sync and install flow ([31151e7](https://github.com/truni46/mera/commit/31151e7b181e2f630bb9428841518b2db5a3ee66))
* **model-runtime:** add reasoning metadata and provider effort handling ([e92df90](https://github.com/truni46/mera/commit/e92df909b62b05daae8e14000ebd3cbcf89f40e9))
* **tools:** add unified tool layer with filesystem and discovery builtins ([7d35d42](https://github.com/truni46/mera/commit/7d35d426dcc5373ec73e8024f5b9c02c796b3d81))
* **web:** add connectors and marketplace settings panels ([245b029](https://github.com/truni46/mera/commit/245b0294940ebf86d143bda0765af69650bb883e))
* **web:** render chat math with KaTeX ([c3cc2ce](https://github.com/truni46/mera/commit/c3cc2ceeb5f156eb7aa0839114cf329b12126539))

## [0.2.0](https://github.com/truni46/mera/compare/v0.1.2...v0.2.0) (2026-12-21)

### Features

* **agent-runtime:** add subagent, handoff, and orchestrator runtimes ([516f0af](https://github.com/truni46/mera/commit/516f0af3678e3417b6c8324a02eddfef26abf337))
* **agent-runtime:** rewrite runtime with task loop and tool batches ([8c88a4c](https://github.com/truni46/mera/commit/8c88a4c1f13751bf99397e18ee062dc8e7f066bb))
* **builtin-tools:** add calculator tool package ([dc398d1](https://github.com/truni46/mera/commit/dc398d170b09e14dba21a36a507c6513c43dae19))
* **chat:** stream assistant activity timeline and retryable errors ([43ddf56](https://github.com/truni46/mera/commit/43ddf56ad357d3a05ac6cf091dc45297fcd99ed7))
* **server:** integrate @mera/agent-runtime for agent and memory ([6431abf](https://github.com/truni46/mera/commit/6431abf757144e2876f16fe2ea2962c8121d8c50))
* **web:** show chat activity timeline and inline retry errors ([258cf59](https://github.com/truni46/mera/commit/258cf59b2d8ffe708375dfa9d4e8f8d631b5937e))

### Bug Fixes

* **agent-runtime:** harden streaming retries and abort handling ([d3c9198](https://github.com/truni46/mera/commit/d3c9198a4e4dfde884517bc5e2fd570d3d739ad1))
* **model-runtime:** preserve Gemini thought signatures on tool calls ([96232f8](https://github.com/truni46/mera/commit/96232f853f168920db4679a7b3c9836d21017892))

## [0.1.2](https://github.com/truni46/mera/compare/v0.1.1...v0.1.2) (2026-12-15)

### Bug Fixes

* **docker:** copy server sources for web typecheck in image build ([c2b62cf](https://github.com/truni46/mera/commit/c2b62cf71f05156d80a3ad62c86e18d0cbaa2e50))

## [0.1.1](https://github.com/truni46/mera/compare/v0.1.0...v0.1.1) (2026-12-15)

### Bug Fixes

* **release:** bump package version and derive image tag from release tag ([9bd13d2](https://github.com/truni46/mera/commit/9bd13d29dcd4870cdc74acac18785fb115920047))

## [0.1.0](https://github.com/truni46/mera/compare/v0.0.0...v0.1.0) (2026-12-15)

### ⚠ BREAKING CHANGES

* **monorepo:** move apps into pnpm workspace, add Hono host, remove Python backend

### Features

* add R2 storage service with boto3 and env config ([72ecb7f](https://github.com/truni46/mera/commit/72ecb7fa93623611a60b6ca7f647b0cb52144c2a))
* add saveOcrMarkdown for R2 OCR output ([baff67f](https://github.com/truni46/mera/commit/baff67fc04215e8ae4ca932f4a276098b16e69df))
* **agent:** migrate the agent capability to tRPC and webapi ([07ab72d](https://github.com/truni46/mera/commit/07ab72d8659fe5fcba06ea2212120d8383e84126))
* **ai:** add model runtime, catalog and BYOK chat model switching ([1e63ec6](https://github.com/truni46/mera/commit/1e63ec6861a71d290bb81c08617cab7ecbc70de0))
* **auth:** add @mera/auth (Better Auth) and move the server to sessions ([223cd1d](https://github.com/truni46/mera/commit/223cd1d6f4a3edb56e01b199b1e74c9d2ec78f92))
* **auth:** move the web client to Better Auth sessions ([ca3769e](https://github.com/truni46/mera/commit/ca3769e15d7f7c35ed8ab77a6159b6d29a39968c))
* **auth:** sign short-lived internal JWTs and expand env variables ([2179fde](https://github.com/truni46/mera/commit/2179fde2d600b5ea17edad26fd3689f4ab73b153))
* **backend:** add storage and port document and folder deletion ([a117588](https://github.com/truni46/mera/commit/a117588105124096b0d1b0022edf3587ac36e427))
* **backend:** add the agent module on LangGraph.js ([0007d42](https://github.com/truni46/mera/commit/0007d42338c85bbf7bbf9343cb3029bb00e64b7a))
* **backend:** build the agent runtime components on LangGraph.js ([a843442](https://github.com/truni46/mera/commit/a84344238b6a064344f56a71befb8dfc3237dccc))
* **backend:** port auth and settings to the gateway ([d5289f5](https://github.com/truni46/mera/commit/d5289f59491bcc61daea6da6ab9b77bb668d5c4b))
* **backend:** port conversations and message history ([8172649](https://github.com/truni46/mera/commit/817264928e7275b40c9a715a27dbb22fed145f47))
* **backend:** port document reads and folder management ([4a21bdb](https://github.com/truni46/mera/commit/4a21bdbeaf58fca48b228eeb354e59abbbba5602))
* **backend:** proxy the Python-owned routes through the gateway ([e19e7c4](https://github.com/truni46/mera/commit/e19e7c4507e4cd61a90ce63eac3bc661959b81e7))
* **backend:** scaffold the TypeScript backend and validate the stack ([80bb56a](https://github.com/truni46/mera/commit/80bb56adcd4566bb63b86246f2761db51924aab8))
* **chat:** migrate the chat capability to tRPC ([8a580ca](https://github.com/truni46/mera/commit/8a580cac4c155ab26f2dcb1eb385fd3a51719f61))
* **chat:** stream grounded chat completions ([03bdc64](https://github.com/truni46/mera/commit/03bdc648e88596a329c0fe1ff8c595e8c48821ff))
* **config:** extract @mera/config (env, logger, AppError) ([b33db43](https://github.com/truni46/mera/commit/b33db43cfd017f1f3b2cf7894148fbf4fff3f680))
* **db:** add @mera/db Drizzle schema with drizzle-zod ([d415768](https://github.com/truni46/mera/commit/d415768be003109e9db51f5a7e14387a763bc4f8))
* **db:** add the core user memory schema and migration ([5507b9a](https://github.com/truni46/mera/commit/5507b9aa25972c4446f23e520439af0e0bda1bc0))
* **db:** add the structured user memory layers ([3efcd67](https://github.com/truni46/mera/commit/3efcd6788664ab1bfb870152e99d258ab7af8464))
* **db:** add the user memory persona documents ([8919fc1](https://github.com/truni46/mera/commit/8919fc13c4968919228c356990fee0edd334b085))
* documents table UI improvements and sidebar collapse behavior ([fce9255](https://github.com/truni46/mera/commit/fce9255ae7556eced5cfcdaa2e835aa9c9c46f61))
* **documents:** add folder navigation backend — folders module + parentId support ([b20100d](https://github.com/truni46/mera/commit/b20100dd6239670672d822378a273157333bf16b))
* **documents:** frontend folder navigation — breadcrumb, folder cards, split DocumentTable ([14a3f24](https://github.com/truni46/mera/commit/14a3f24383e9f7d914228ed3503d319251ed3c46))
* **file:** add @mera/file document loaders and drop the old storage integration ([dc4b1a4](https://github.com/truni46/mera/commit/dc4b1a4603e2cebc36328fd9c69370fd66a47c25))
* **knowledge:** migrate the knowledge capability to tRPC and webapi ([e2f931b](https://github.com/truni46/mera/commit/e2f931b8e1dd20696e51fb89a60f46c24c265f5d))
* **knowledge:** upload, storage and parse->chunk->embed pipeline ([578f860](https://github.com/truni46/mera/commit/578f8601583c9c9f5e78fb3a6ff4254e06b81061))
* **memory:** add a per-agent memory toggle ([a165c45](https://github.com/truni46/mera/commit/a165c458375db3b93d4eb4eab5a6a95f771a0399))
* **memory:** add the Memory Agent chat stream ([2336cf1](https://github.com/truni46/mera/commit/2336cf10b8cc9072714fcf050d0b941b6107bf23))
* **memory:** add the memory tRPC router ([0db81f2](https://github.com/truni46/mera/commit/0db81f248c026312810cebd624e469c141832c9a))
* **memory:** extract and consolidate memories from conversations ([e8cbfae](https://github.com/truni46/mera/commit/e8cbfae69eea5b4472e5b8770a4dd349b56f5bd3))
* **memory:** recall memories into chat and agent turns ([339ea7a](https://github.com/truni46/mera/commit/339ea7aa4eb59eb1339612dc44ab0656dca1e411))
* **memory:** resolve entities and link them into a graph ([e9d0aea](https://github.com/truni46/mera/commit/e9d0aeaf32fce628a6ada40c1957863fe2864142))
* **model-runtime:** add provider adapters and live model listing ([77a1c71](https://github.com/truni46/mera/commit/77a1c710bcf108ddd3b21f09f59cd62e96d6c025))
* **model-runtime:** expand provider support and drop legacy embeddings ([ecaaf84](https://github.com/truni46/mera/commit/ecaaf8495e4b8857937fbdd17c98d1f55ab9dc29))
* **models:** enrich catalog with live metadata and models.dev fallback ([4184c80](https://github.com/truni46/mera/commit/4184c80f77c359e500189b35145d96fe73c884d7))
* **observability:** add Hono HTTP and tRPC telemetry middleware ([a0dce52](https://github.com/truni46/mera/commit/a0dce52d670f89106ad04b0a6630a966d18d1815))
* **observability:** add metadata-only OTel and self-hosted Langfuse stack ([c88fa0b](https://github.com/truni46/mera/commit/c88fa0b01dd8b84d68d97be2f378ffa39013d166))
* **openapi:** add the public REST app with API-key auth ([85d3550](https://github.com/truni46/mera/commit/85d3550e64c82045f66ce3c61fb03a3facadab97))
* **openapi:** expose conversations and messages on the public REST surface ([dca6768](https://github.com/truni46/mera/commit/dca67688e2185638fb8859a9a5b3b0b63a0db63a))
* process R2 documents via temp download with concurrency semaphore ([de1bcdf](https://github.com/truni46/mera/commit/de1bcdfd2ce1ef8bb44af3a2f559cf3a287dc06c))
* **rag:** retrieve document context from pgvector ([2a45fdf](https://github.com/truni46/mera/commit/2a45fdf61049240c825395a645c555a48aa82da2))
* serve document files and OCR text from R2 ([e1974e5](https://github.com/truni46/mera/commit/e1974e515f12c10391b0afa05bfc70f580fe3189))
* **server:** serve the live model catalog behind BYOK keys ([586f008](https://github.com/truni46/mera/commit/586f008e2893f4665d4d391f4e3776c33255d5e8))
* storage-aware delete, retry, context, and summary reads ([779eb2c](https://github.com/truni46/mera/commit/779eb2cf25d3e12d00f872a7e566809c8bd400d4))
* swap logo from png to svg ([3cc9673](https://github.com/truni46/mera/commit/3cc9673125cc22aab85783ba9488ed5f6b48cd41))
* **trpc:** mount tRPC with a user router and typed client ([35de8d6](https://github.com/truni46/mera/commit/35de8d6b1030287e6ca4f0ba61ee52143fdbbcdf))
* upload documents to R2 when R2 enabled ([0b59f3a](https://github.com/truni46/mera/commit/0b59f3a6eccf803be4bfea4ea92425ba7f8c2ee7))
* **user:** migrate the user capability to tRPC ([106e33e](https://github.com/truni46/mera/commit/106e33e0f35078501b15e329c41df8c73680dbea))
* **web:** add model and agent pickers to the composer ([18508be](https://github.com/truni46/mera/commit/18508be527ea732e474cfe534730df4da3cd62a5))
* **web:** add the Memory Agent chat panel ([52a6def](https://github.com/truni46/mera/commit/52a6def629e8d614bf405c004f9ce4de7db4c841))
* **web:** manage memories through tRPC ([7670995](https://github.com/truni46/mera/commit/7670995dded7913a0689d7c8f8098355c7f8e23a))
* **web:** move conversations, history and the chat stream onto tRPC and webapi ([6c10964](https://github.com/truni46/mera/commit/6c10964a0d6970d5da17c140a2f2350f3c333712))
* **web:** read and save settings through tRPC ([04f15e4](https://github.com/truni46/mera/commit/04f15e4e51f7fce89ab78af0ba23d1c034f20785))
* **web:** read the document tree through tRPC and webapi ([d45fa4b](https://github.com/truni46/mera/commit/d45fa4b7a5528d8924a6bf3e4d4683e387ba0873))
* **web:** rebuild sign-in and add password reset with legal pages ([e573928](https://github.com/truni46/mera/commit/e573928ec388b7abbd6755f49f07de7c7c3908fc))
* **web:** redesign settings with provider cards and an editable profile ([2fd4362](https://github.com/truni46/mera/commit/2fd43623c213fb3530ea60c02a11d2553d9b3747))
* **web:** wire tRPC client with React Query, read the profile via user.me ([61f817f](https://github.com/truni46/mera/commit/61f817f5463e2ef05f05a9f6a6a99bdbcd072c8a))

### Bug Fixes

* address review findings for R2 storage implementation ([37b740a](https://github.com/truni46/mera/commit/37b740a36bb6369f46a98980d01d7bf53b75d3fd))
* **backend:** add CORS to the gateway ([0be4e43](https://github.com/truni46/mera/commit/0be4e43ac4b58712b85cbac44822f33d97ba1421))
* **release:** use conventionalcommits preset v9 for writer compatibility ([2b35f76](https://github.com/truni46/mera/commit/2b35f76cf619a1f2ddf97362e2d152b8bb9d0c68))

### Code Refactoring

* **monorepo:** move apps into pnpm workspace, add Hono host, remove Python backend ([4b5347d](https://github.com/truni46/mera/commit/4b5347d5ce1cdff2682f00cd6b88f55ff32b139b))
