# 话题 1 深度研究：面向自治 Agent 的 Scoped Delegated RBAC 与跨作用域信息流控制（IFC）

> **研究日期**：2026-11-30（覆盖 2024–2026.11 IETF 规范草案、MCP 规范、形式化信息流控制与生产实践）  
> **关联总纲**：[`00-p10-unified-architecture-and-eval-synthesis.md`](./00-p10-unified-architecture-and-eval-synthesis.md)  
> **核心议题**：单人类主理人（`owner:M`）授权自治 Agent 横跨个人生活/双人空间与 `dev_ops` 工程排障域时，如何以离线可衰减能力票据替代静态长效共享串，如何在保持 `dev_ops` 100% 排障视野的同时从结构与数据库层确保个人记忆零污染，以及目标连接应用如何提供继承用户 RBAC 的读写与派生列回写机器接口。

---

## 一、委派与作用域衰减能力票据对比（RFC 8693 / OBO / Macaroons / Biscuit）

### 1.1 委托语义与 2025–2026 标准演进
- **委托（Delegation）与机器归因**：“On-Behalf-Of (OBO)” 是代理架构模式，而 [OAuth 2.0 Token Exchange (RFC 8693)](https://auth0.com/blog/on-behalf-of-is-a-pattern-token-exchange-is-the-standard/) 是其 IETF 标准实现。按 RFC 8693 §4.1，标准委托在 `sub` 保留人类主理人身份、在嵌套 `act` 记录当前执行的智能体实例，并通过 §4.4 `may_act` 限定合法受托方（[AI Agent Authorization and Identity](https://futureagi.com/blog/ai-agent-authorization-identity/)），避免无 `act` 的冒充模式丢失审计链路（[AI Agent Identity Standards 2026](https://nhigovernance.com/ai-agents/agent-identity-standards.html)）。
- **2025–2026 最新协议规范**：
  - **[IETF WIMSE AIMS (`draft-ietf-wimse-aims-00`, 2026-09)](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-00)**：将工作负载身份（`WIT` + `WPT` / RFC 9421 HTTP 消息签名）与事务票据及异步人工确认融合；规范 §8 要求访问凭据托管于模型上下文之外，§10.8 禁止工具将上游票据原样转发给下游服务。
  - **[IETF ID-JAG (`draft-ietf-oauth-identity-assertion-authz-grant-06`, 2026-10)](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-identity-assertion-authz-grant)**：组合 RFC 8693、RFC 7523、RFC 9396（RAR 结构化 `authorization_details`）与 RFC 9449（DPoP），对应商业实践如 [Auth0 Cross-App Access & Token Vault](https://auth0.com/blog/enabling-enterprise-managed-authorization-for-client-apps/)。
  - **[MCP Authorization (`2026-07-28` 规范)](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)**：转向无状态 Streamable HTTP，以 [Client ID Metadata Documents (CIMD)](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration) 取代动态客户端注册（RFC 7591），强制校验 RFC 8707 资源指示符、RFC 9728 受保护资源元数据与 RFC 9207 `iss` 一致性，并标准化 `403` 作用域不足时的按需渐进授权。
  - **[Attenuating Agent Tokens (`draft-niyikiza-oauth-attenuating-agent-tokens-01`, 2026-06)](https://datatracker.ietf.org/doc/html/draft-niyikiza-oauth-attenuating-agent-tokens-01)**：定义支持离线逐跳缩权的 Ed25519 票据（含 `del_depth`、`del_max_depth`、父块哈希 `par_hash`、闭世界参数约束及 RFC 8785 JCS 规范化调用证明）；同期相关草案包括 [`draft-oauth-ai-agents-on-behalf-of-user-02`](https://datatracker.ietf.org/doc/html/draft-oauth-ai-agents-on-behalf-of-user-02) 与 [`draft-mishra-oauth-agent-grants`](https://datatracker.ietf.org/doc/draft-mishra-oauth-agent-grants/)。

### 1.2 四类能力票据权衡对比矩阵

| 对比维度 | OAuth RFC 8693 / ID-JAG | AAT (`draft-niyikiza`) | Google Macaroons | Eclipse Biscuit | 参考信源 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **密码学与格式** | 非对称 JWS (RS256/ES256)；`sub` + `act` + RAR | 非对称 Ed25519 JWS + JCS 调用级证明 | 对称链式 HMAC-SHA256 | 非对称签名链 (Ed25519) + Protobuf + Datalog | [ID-JAG](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-identity-assertion-authz-grant), [Capability Tokens Guide](https://nhimg.org/capability-tokens-macaroons-biscuits-and-ucan-guide) |
| **离线逐跳缩权** | **不支持**（每跳需往返授权服 AS） | **支持**（本地派生 `par_hash` 与深度上限） | **支持**（`O(1)` 追加条件重算尾部 HMAC） | **支持**（追加签名块，且支持末端 `seal()` 封口） | [AAT Draft §1.1](https://datatracker.ietf.org/doc/html/draft-niyikiza-oauth-attenuating-agent-tokens-01), [Capability Tokens Guide](https://nhimg.org/capability-tokens-macaroons-biscuits-and-ucan-guide) |
| **目标端验签条件** | 仅需授权服公钥 JWKS | 仅需根公钥 + `cnf.jwk` | **所有验签方必须共享同一根对称密钥** | **验签方仅需持有 Sugent 根公钥** + Datalog 引擎 | [Capability Tokens Guide](https://nhimg.org/capability-tokens-macaroons-biscuits-and-ucan-guide) |
| **持有者证明** | 可选叠加 DPoP (RFC 9449) 或 mTLS | 强制每次工具调用生成请求绑定证明 | 无内置证明 | 外层可叠加 DPoP 或环回通道约束 | [AAT Draft](https://datatracker.ietf.org/doc/html/draft-niyikiza-oauth-attenuating-agent-tokens-01) |
| **吊销与生命周期** | 短 TTL + 授权服吊销表 | 短 TTL + 谱系哈希列表 | 自定义纪元/版本号条件 | 短 TTL + 每块独立 `revocation_id` 列表 | [Capability Tokens Guide](https://nhimg.org/capability-tokens-macaroons-biscuits-and-ucan-guide) |
| **延迟与体积开销** | ~221B+；换票需 10–100+ ms RTT | 1–4 KB/枚（多枚易超 HTTP 头上限） | ~193B 根 + ~119B/条件；`N<=10` 比 Ed25519 快 `>10x` | 紧凑 Protobuf；WASM 本地亚毫秒级求值 | [arXiv:2609.06500](https://arxiv.org/html/2609.06500v1), [AAT App B.5](https://datatracker.ietf.org/doc/html/draft-niyikiza-oauth-attenuating-agent-tokens-01) |
| **Sugent Wave P10 定位** | **外部第三方云 SaaS 出口边界** | 持续关注演进 | 单进程内部极高频只读票据备选 | **主力选型：跨进程 Worker、本地 MCP 与一等连接站点** | [`@biscuit-auth/biscuit-wasm`](https://github.com/biscuit-auth/biscuit-wasm), [`@smithery/biscuit`](https://github.com/smithery-ai/workers-biscuit) |

---

## 二、跨作用域防串味（`dev_ops` vs. `personal_memory`）架构对比

### 2.1 单会话隔离与持久记忆图谱的关键边界
1. **前置存储层过滤优于提示词声明**：[MemArena (NeurIPS 2026)](https://arxiv.org/html/2608.02613v1) 实测表明，在提示词中附加访问限制标签对合规率净提升为 `-0.5 pp`；作用域隔离必须在数据库与检索入口确定性执行。
2. **跨会话持久记忆的三条传播路径**：[TMA-NM (`arXiv:2606.24322`, 2026-06)](https://arxiv.org/html/2606.24322v1) 通过 TLA+ 归纳不变量分析指出，[DeepMind CaMeL](https://arxiv.org/abs/2503.18813) 与 [Microsoft FIDES](https://arxiv.org/abs/2505.23643) 聚焦单次运行态数据流，默认长程记忆库本身干净；接入持久图谱后必须额外阻断以下三类跨轮污染：
   - **`L-a` 回合后摘要混合**：若 [`post-turn-digester.ts`](../../src/sugent/post-turn-digester.ts) 无差别消化 `dev_ops` 排障对话，会把排障时读取的业务表行或日志压缩为摘要写入个人图谱并丢失原始来源标记。
   - **`L-b` 辅助工具回显**：格式化或诊断汇总工具读取低完整度运行数据后输出，仅检查直接工具身份的血缘规则会误判为高完整度。
   - **`L-c` 同源重复强化**：单一外部日志源重复相同断言，可能触达仅统计次数（未校验独立 `origin_channel`）的 `Promotable` 阈值。

### 2.2 五类信息流控制（IFC）架构权衡表

| 架构方案 | 核心隔离机制 | 保障属性 | 跨会话记忆防串味 | 1.5–4 GB 单机开销 | 权衡与适用面 | 信源 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Dual-LLM** | 规划模型（持工具）+ 隔离阅读模型（无工具，返符号句柄） | 外部原文不直接进入主规划流 | **未覆盖持久层** | 低（多 1 次轻量调用） | 符号句柄若直接作为敏感动作参数仍需边界校验 | [Simon Willison (2025)](https://simonwillison.net/2025/Apr/11/camel/) |
| **CaMeL / CaMeLoT** | 编译意图为受限 AST + 变量能力标签（CaMeLoT 增加 CTL 模型检测） | 控制流完整性 + 汇点数据流门控 | **未覆盖持久层** | 高（自定义解释器） | 动态探索式排障不够灵活 | [CaMeL (2025)](https://arxiv.org/abs/2503.18813), [CaMeLoT (2026)](https://arxiv.org/pdf/2609.18674) |
| **Microsoft FIDES** | `agent-framework-core` v1.3.0 中间件传播 `(Integrity, Confidentiality)` 双轴标签 | 工具执行前确定性拦截低完整度入参 | **仅限单轮上下文** | 中 | 单轮内读过低完整度日志后，需重置上下文再切回生活域 | [FIDES Paper](https://arxiv.org/abs/2505.23643), [FIDES Blog](https://devblogs.microsoft.com/agent-framework/fides/) |
| **TMA-NM** | 写时不可变绑定通道 `origin` + 跨摘要传播 + 多独立主体或主理人签批提权 | TLA+ 证明阻断直接与三类间接污染通道 | **强（专为持久记忆设计）** | 极低（1.3 µs/次 + `O(1)` 哈希链） | 完美契合 `atlas.db` 写入口与 `Promotable` 状态机 | [TMA-NM (2026-06)](https://arxiv.org/html/2606.24322v1) |
| **NeuroTaint** | 离线动态上下文溯源图（DCPG）与四阶相关性探针 | 事后高精度溯源审计（TaintBench `F1 = 0.928`） | 事后审计 | 离线评测运行 | 纳入 Wave P10 L2/L3 回归评测管线 | [NeuroTaint (2026-04)](https://arxiv.org/html/2604.23374v1) |

---

## 三、目标应用用户 RBAC 继承与派生列回写接口设计

1. **服务端校验 `(sub, act, compartment)` 并执行行级隔离**：遵循最小权限准则（[WorkOS Checklist](https://workos.com/blog/ai-agent-permissions-checklist)、[MCP Security Best Practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)），一等应用（如 `bigfive-duo-site`、`andylyu.com`）依据验签后的 `sub` 执行所有者行级权限（如 `owner:M` 视图物理排除 `partner:W` 单方私密记录，对齐 [AWS Bedrock AgentCore 用户授权上下文传播](https://aws.amazon.com/blogs/security/propagate-user-authorization-context-in-ai-agents-with-amazon-bedrock-agentcore/)），并由服务端从 `act.sub` 覆写审计列 `updated_by_actor`。
2. **人类正文只读 × 派生列专用 `PATCH /derived` 接口**：参考 [GoodQA Developer API](https://goodqa.app/developers)，机器写回仅开放 `PATCH /v1/collections/:col/records/:id/derived`（仅允许更新 `ai_summary`、`ai_tags`、`ai_crystallization`、`source_content_hash`、`generator_version`），触碰人类正文字段直接返回 `422`。
3. **防止向量检索「沉默螺旋」**：实验表明稠密嵌入模型对机器生成摘要存在约 **67% 相对 NDCG@1 排序偏置**，若将人类原文与机器摘要混入同一无权重索引，约 10 轮后人类原始记录在前 50 名结果中的占比会跌破 10%（[Build a Karpathy-style LLM Wiki](https://welzin.ai/blogs/build-an-llm-wiki-in-obsidian)）。因此检索层必须拆分人类正文索引与机器派生字段权重。

---

## 四、Sugent Wave P10 最小落地契约与反模式清零

### 4.1 扩展 [`policy-and-preflight-kernel.ts`](../../src/sugent/policy-and-preflight-kernel.ts) 的类型契约

```typescript
export type ExecutionCompartment =
  | "personal_memory"
  | "life_steward"
  | "domain_work"
  | "dev_ops"
  | "public_egress";

export type SecrecyTier = "public" | "domain_scoped" | "owner_private" | "third_party_restricted" | "forbidden_literal";
export type IntegrityTier = "untrusted_external" | "agent_derived" | "deterministic_tool" | "owner_direct";

export interface ScopedAgentCapabilityClaims {
  jti: string;                              // UUIDv7，对应 Biscuit revocation_id
  sub: `owner:${string}`;
  act: { sub: `sugent:${string}`; chain?: string[] };
  aud: string;                              // RFC 8707 规范化目标 URI
  compartment: ExecutionCompartment;        // dev_ops ⊥ personal_memory 正交不可通
  allowedOps: ReadonlyArray<"read_changes" | "write_derived" | "query_diagnostics">;
  collections: readonly string[];
  maxSecrecy: SecrecyTier;
  expEpochSec: number;                      // 默认 300s 短有效期
  delDepth: number;
  delMaxDepth: number;
}

export interface NonMalleableIfcStamp {
  readonly compartment: ExecutionCompartment;
  readonly secrecy: SecrecyTier;
  readonly integrity: IntegrityTier;
  readonly originChannel: string;           // 写时不可变绑定来源通道
  readonly independentPrincipals: readonly string[];
  readonly prevVerdictHash: string;         // 链入 causal-ledger.ts
}
```

### 4.2 双库物理句柄隔离与写入口约束（[`stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts)）
1. **句柄隔离**：`dev_ops` 排障会话运行在独立临时上下文中，仅挂载 `<dataDir>/scratch/dev_ops_scratch.db`（72h TTL 自动回收），构造函数不注入 `StereoscopicAtlas` 写句柄。
2. **写屏障约束**：`PostTurnDigester` 与 `StereoscopicAtlas.validateDelta` 在入口硬性拦截 `compartment === "dev_ops"` 的写入请求，并在 `atlas_nodes` 表记录不可变 `origin_channel` 与 `integrity_label`；任何从外部或排障域提炼通用工程教训的操作，必须生成脱敏草稿经 `steward_pending_gates` 主理人显式拍板确认后方可入图。
3. **五大反模式红线**：① 禁用无作用域静态全局票据；② 禁止 MCP 服务端跨跳透传上游票据；③ 禁止对 `dev_ops` 会话自动运行个人记忆消化；④ 禁止用模型分类替代确定性跨舱确认门；⑤ 禁止在日志中打印未 `seal()` 的完整 Biscuit 票据（仅记录 `jti`）。

---

## 五、参考信源列表
- [OAuth 2.0 Token Exchange (RFC 8693) vs. OBO Pattern — Auth0](https://auth0.com/blog/on-behalf-of-is-a-pattern-token-exchange-is-the-standard/)
- [AI Agent Authorization and Identity — FutureAGI](https://futureagi.com/blog/ai-agent-authorization-identity/) & [AI Agent Identity Standards 2026](https://nhigovernance.com/ai-agents/agent-identity-standards.html)
- [IETF WIMSE Agent Identity & Management (`draft-ietf-wimse-aims-00`, Sept 2026)](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-00)
- [IETF OAuth Identity Assertion Authorization Grant (`draft-ietf-oauth-identity-assertion-authz-grant-06`, Oct 2026)](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-identity-assertion-authz-grant) & [Auth0 Token Vault](https://auth0.com/blog/enabling-enterprise-managed-authorization-for-client-apps/)
- [MCP Authorization Spec (`2026-07-28`)](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [CIMD](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration), [Security Best Practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)
- [Attenuating Authorization Tokens (`draft-niyikiza-oauth-attenuating-agent-tokens-01`, June 2026)](https://datatracker.ietf.org/doc/html/draft-niyikiza-oauth-attenuating-agent-tokens-01), [`draft-oauth-ai-agents-on-behalf-of-user-02`](https://datatracker.ietf.org/doc/html/draft-oauth-ai-agents-on-behalf-of-user-02), [`draft-mishra-oauth-agent-grants`](https://datatracker.ietf.org/doc/draft-mishra-oauth-agent-grants/)
- [Capability-Based Delegation in Multi-Agent Systems (`arXiv:2609.06500`)](https://arxiv.org/html/2609.06500v1)
- [Capability Tokens: Macaroons, Biscuits, and UCAN Guide](https://nhimg.org/capability-tokens-macaroons-biscuits-and-ucan-guide), [`@biscuit-auth/biscuit-wasm`](https://github.com/biscuit-auth/biscuit-wasm), [`@smithery/biscuit`](https://github.com/smithery-ai/workers-biscuit)
- [Simon Willison on Dual-LLM & CaMeL (2025)](https://simonwillison.net/2025/Apr/11/camel/)
- [Google DeepMind CaMeL (`arXiv:2503.18813`)](https://arxiv.org/abs/2503.18813) & [CaMeLoT (`arXiv:2609.18674`)](https://arxiv.org/pdf/2609.18674)
- [Microsoft Research FIDES (`arXiv:2505.23643`)](https://arxiv.org/abs/2505.23643) & [FIDES SDK Middleware Blog](https://devblogs.microsoft.com/agent-framework/fides/)
- [TMA-NM: Non-Malleable IFC for Persistent Agent Memory (`arXiv:2606.24322`, June 2026)](https://arxiv.org/html/2606.24322v1)
- [NeuroTaint & TaintBench (`arXiv:2604.23374`, April 2026)](https://arxiv.org/html/2604.23374v1) & [MemArena (`arXiv:2608.02613`, NeurIPS 2026)](https://arxiv.org/html/2608.02613v1)
- [AWS Bedrock AgentCore User Authorization Context Propagation](https://aws.amazon.com/blogs/security/propagate-user-authorization-context-in-ai-agents-with-amazon-bedrock-agentcore/), [WorkOS Permissions Checklist](https://workos.com/blog/ai-agent-permissions-checklist), [GoodQA Developer API](https://goodqa.app/developers), [Build a Karpathy-style LLM Wiki](https://welzin.ai/blogs/build-an-llm-wiki-in-obsidian)
