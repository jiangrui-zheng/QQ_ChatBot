# 流萤 · QQ 群聊机器人

用腾讯官方 QQ 机器人收发消息，用 OpenAI Responses API 生成流萤的回复。适合单台 Linux 云服务器常驻，SQLite 存储，不需要 GPU、个人 QQ 挂机、域名或公网管理端口。流萤为同人角色，和游戏官方无关。机器人在 QQ 中展示的名称与头像还需在腾讯侧设置并通过审核。

## 快速启动

从 GitHub 克隆项目，或下载源码并解压到本地。

```bash
git clone https://github.com/jiangrui-zheng/QQ_ChatBot.git
cd QQ_ChatBot
```

| 场景 | 命令 |
| --- | --- |
| 已配置本机 Node.js 24，第一次使用 | 在工程目录执行 `npm ci --ignore-scripts`，再运行 `bash deploy.sh init`。已安装依赖可跳过。 |
| 本机运行，不需要 Docker | `bash local.sh demo` 离线试用。真实使用前把项目 Key 写进 .env，执行 `bash local.sh start`。缺少 QQ 凭据时会自动出现二维码。 |
| 新的 Linux 云主机，已有 Docker | 在项目根目录执行 `bash deploy.sh start`，按提示输入项目 Key 并扫码。只需离线体验时执行 `bash deploy.sh demo`。 |
| 查看面板 | 默认通过 SSH 隧道访问 http://127.0.0.1:8787 。在服务器自己的私密终端执行 `grep '^ADMIN_TOKEN=' .env` 取得管理口令。 |

机器人只从项目环境变量 OPENAI_API_KEY 读取 OpenAI API 密钥，不使用 Codex 登录状态、配置或订阅。源码压缩包不含 .env、原始密钥、聊天记录、用量账本和本机依赖。请勿把这些文件上传到公开仓库。需要迁移时单独用安全通道传递敏感文件。

## 从这里开始

准备有 Docker Engine 和 Compose v2 插件的 Linux 主机，能够访问 npm、Docker 镜像仓库、QQ 开放平台和 OpenAI 官方 API。参考 [Docker 的安装文档](https://docs.docker.com/engine/install/) 和 [Compose 启动选项](https://docs.docker.com/reference/cli/docker/compose/up/)。小群可从 1 核、1～2 GiB 内存的机器试起，构建时预留内存和磁盘空间。这个容量是起步建议，尚未做压力测试。

先核对 [OpenAI 支持地区](https://help.openai.com/en/articles/7947663-chatgpt-and-openai-api-supported-countries-and-territories)，确保实际访问和提供服务的范围符合要求。先征得群成员同意，再开启记录上下文、传送图片或全量群消息。管理员可以在面板看到获准会话的聊天记录。

### 1. 先跑离线演示

在包含 compose.yaml 的目录执行。命令首次执行会在本机生成权限为 600 的 .env 和随机管理口令。请勿把管理口令、密钥或二维码粘贴到公开群聊或工单。

```bash
bash deploy.sh init
bash deploy.sh demo
grep '^ADMIN_TOKEN=' .env
```

演示使用独立的 demo.sqlite 和固定回复，运行期不调用 OpenAI 或 QQ。首次构建仍需联网下载镜像和依赖。构建会执行自动化测试。演示和正式实例共用端口，启动其中一个会切换当前模式。切换后要重新登录。

### 2. 打开管理面板

在自己电脑的终端建立隧道，替换 SSH 用户和服务器地址。若已在服务器本机操作，可直接访问回环地址。

```bash
ssh -N -L 8787:127.0.0.1:8787 用户名@服务器地址
```

打开 [本地管理台](http://127.0.0.1:8787)，粘贴上一步 ADMIN_TOKEN 等号右边的值。关闭隧道只会断开面板，已在云端启动的机器人继续运行。不需要在安全组开放 8787。不要把管理台通过公网 HTTP 转发出去。

在「概览」试发“叫我小宇”“我喜欢布丁”“我喜欢什么”，再到「记忆」查看记录。可在「表情包」导入三张内置静态表情，模拟对话会显示［表情］。演示里的设置与真正的机器人相互独立。

### 3. 接入真实 GPT 与 QQ

准备可用的 [OpenAI 项目 API Key](https://platform.openai.com/api-keys) 和 API 计费额度。请在私密交互终端执行以下命令。它会在缺少 Key 时隐藏输入，并在缺少 QQ 凭据时显示腾讯二维码。

```bash
bash deploy.sh start
```

用手机 QQ 扫码授权**一个机器人**。扫码绑定的是机器人应用，个人 QQ 的聊天和联系人不会被接管。脚本把授权得到的 AppID、AppSecret、可选的扫码用户 OpenID 写入本机 .env。二维码过期或账号不满足条件时，重新运行 `bash deploy.sh bind`，或从 [QQ 开放平台](https://q.qq.com/) 获取机器人凭据。扫码需要交互式终端，请勿把二维码截图交给他人。

已有凭据可以在 .env 中手工设置 OPENAI_API_KEY、QQ_APP_ID、QQ_APP_SECRET，再执行 `bash deploy.sh up`。如果平台要求测试成员、沙箱群、服务器公网出口 IP 白名单或能力审核，在腾讯后台完成对应配置。若提示“仅限沙箱”或账号被停用，先处理平台状态。机器人不会尝试规避平台限制。

在管理台确认状态为「QQ 已连接」。扫码返回 QQ_OWNER_OPENID 时只自动允许该用户的私聊。其他私聊需在面板单独准入。请使用指定的创建者账号扫码。

### 4. 第一次加群

默认使用 `QQ_GROUP_ACCESS=owner`。机器人只能根据腾讯推送的[入群事件](https://github.com/tencent-connect/bot-docs/blob/main/docs/develop/api-v2/server-inter/group/manage/event.md)决定是否提供群服务，无法拦截 QQ 客户端的邀请动作。

1. **创建者本人邀请。** 在流萤在线时将她拉入目标群。实测新群的入群操作者 OpenID 与绑定创建者的私聊 OpenID 完全一致时，该群自动准入，无需取码。同一账号在不同群与私聊中的[标识](https://github.com/tencent-connect/bot-docs/blob/main/docs/develop/api-v2/dev-prepare/unique-id.md)不保证相同。
2. **仅在“待验证”时取码。** 若两个标识不同，由实际邀请者在群里选中流萤并发送 `@流萤 开群`。在 5 分钟内用绑定的创建者账号私聊流萤，发送 `确认开群 验证码`，把“验证码”替换为该群返回的代码。**只确认自己刚刚亲自邀请的群，不接受他人转发的码。** 这一步确认创建者同意此次邀请，无法证明两端操作者是同一人。验证码一次有效，重启作废。验证指令不送 GPT，不写入聊天记忆。授权成功后会保存在数据库中。
3. @ 流萤发送“晚上好”。确认日志、回复和今日用量。去「表情包」导入内置表情或上传有权使用的图片。机器人自行选择情绪，程序只允许从管理员图库挑选文件。
4. **群主设置消息范围。** 使用最新版手机 QQ，打开群成员列表 → 点流萤头像 → 右上角齿轮 →「机器人可获取的群聊消息范围」。只需点名回复可选“仅 @”，需要连续对话或普通群聊插话时，经群友同意后选“获取群内全部消息”。[主动推送开关](https://bot.q.qq.com/wiki/#机器人权限设置)独立控制定时推送等主动消息，不影响普通回复。
5. 测试插话时可暂时提高候选概率，冷却设低。先发一条有话题的普通消息，再发另一条。无价值、重复、明确 @ 别人的内容可能会被略过，即使设为 100% 也允许模型保持安静。仅需 @ 模式时将概率设为 0、关闭点名识别和连续对话，并在手机 QQ 选择“仅 @”。

面板显示[腾讯返回的群状态](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_bot_state.get.html)和最近实际收到非 @ 消息的时间。接口未授权、状态缺失或未知时请以手机 QQ 设置为准。

收到退群或新入群事件时，旧授权和待验证的码会失效。若离线期间腾讯未补发事件，无法得知遗漏的成员变更。缺少入群事件的群需在机器人在线时由创建者重新邀请。管理员可在「会话与准入」停用或恢复已确认群，无法手动勾选未验证群。升级前没有验证记录的旧群默认关闭。

首次开启创建者模式时按机器人实例记录创建者私聊 OpenID 的指纹。扫码身份缺失或与最初绑定不一致时，群服务会锁定，需恢复原创建者绑定。禁止根据昵称、数字 QQ 号、群主或管理员角色、群号和聊天正文判断创建者身份。只有明确需要改用人工审批时才将 `QQ_GROUP_ACCESS` 设为 `manual` 并重启。人工模式下按群内首次 @ 的时间在面板核对 OpenID，再逐群勾选允许并保存，首条消息不会重放。

## 能力与边界

| 功能 | 具体行为 |
| --- | --- |
| 私聊与群聊 | 腾讯 [接入文档](https://bot.q.qq.com/wiki/develop/api-v2/) 说明账号及凭据。程序通过官方 SDK WebSocket 订阅 GROUP_AND_C2C_EVENT，处理 C2C、群 @、全量群消息和机器人入群、退群事件。 |
| 连续对话 | 已准入群默认开启，可在「会话与准入」里按群关闭。以服务器收到真正 @ 流萤的时间起算，60 秒内同一用户可在原群继续聊天、看图或发画图指令。直接回复和画图共用月预算，画图仍受生图开关控制。再次 @ 会重新计时，普通续聊、文字点名和消息重投不会延长时间。其他群友可以独立开启自己的窗口，@ 别人或引用其他群友不沿用窗口。重启、修改会话设置或编辑记忆后需重新 @。 |
| 群内主动参与 | [群 @ 事件](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/group_at_message_create.html) 只覆盖提及。[全量事件](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/group_message_create.html) 需开启接收所有消息。没有收到的群聊、加入前的历史和其他会话均不可见。本项目在收到事件后带原消息 ID 回复，不做无触发定时群发。 |
| 分段与风控 | 一次最多两段文字加一张图。首段文字生成后立即发送。开启自然延迟时，仅在同一条回复的后续分段和表情包前模拟停顿。SDK 负责消息序号。按 [消息收发规则](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/overview.html)，被动回复有时间和次数限制，主动推送另受平台限制。机器人不保证送达被平台拒绝的内容。 |
| 引用与图片 | 优先查本会话近期索引，其次使用 QQ 推送的引用原文。索引缺失且平台未附原文时无法复原。每轮至多识别一张来自白名单 QQ 附件域名的 PNG、JPEG、WebP 或 GIF，最大 3 MiB，GIF 只读取首帧。过期、损坏、过大或非白名单域名图片可能无法识别。正文里的任意 URL 都不会由机器人抓取。 |
| 表情与语气 | 管理员可上传、预览、改情绪标签或删除表情。每张最大 3 MiB，图库最多 80 张，可发 GIF，是否成功取决于 QQ 媒体权限。内置三张由浏览器用本地矢量代码绘制为静态 PNG。 |
| 预算和冷却 | 所有会话共用每自然月 100 美元预算，每月 1 日北京时间 00:00 开始新账期。没有每日金额、每日调用次数或单群次数上限。随机候选概率默认 6%，同群两次插话尝试至少间隔 180 秒。直接点名与 @ 不受插话冷却限制。关闭插话可把候选概率设为 0。 |

## 生图与看图

群聊里从 QQ 的 @ 列表选中流萤，可以同一条发「@流萤 画图 一只橘猫」，也可以先发「@流萤 在吗」，60 秒内再发「画一张末光」。无需等待第一句回复。QQ 如果仅推送 @ 消息，就要在画图那条消息里也 @ 她。私聊直接发送即可。只有已准入的会话可以使用。管理面板「会话与准入」可分别开关看图和生图。

| 示例 | 流萤的处理方式 |
| --- | --- |
| `画图 星空下的列车，水彩风格` | 生成一张 1024 × 1024 的 JPEG 并回复原会话。也支持 `生图 描述`、`画一张…`。描述最多 400 字。带有图片附件时会按原图和描述改图。 |
| 附图并发送「@流萤 参考画风，画一张穿雨衣的流萤」 | 以参考图的线条、色彩、比例和留白为依据画新内容。可以改成「参考这个风格，帮我画一张…」。单纯问画风或索要文字提示词不会触发这条规则。 |
| 附图并发送 `改图 把人物换成流萤，保留动作和配字` | 看图和生图都开启时，直接调用改图接口，省去聊天模型转述的费用。 |
| 引用群友发的表情包，发送 `@流萤 改图 把字换成“再来一口”` | 取引用图。QQ 只推引用索引时，查本群过去 60 秒的对应附件，拿不到就提示重发。 |
| 先发图片，60 秒内再发 `@流萤 改图 加一副墨镜` | 仅使用本人在同一会话发来的最近一张图。普通的「画图 星空」不会自动带上前图。 |
| 直接发图并提问 | 使用聊天模型看图，计入普通聊天次数。 |

- 引用别人的消息时请在本条消息中 @ 流萤，例如「@流萤 他这句话是什么意思」。机器人按本会话最近的 24 条记录或 QQ 附带的原文读取引用，最多提供 250 字。引用不触发自动执行，引用原文中的画图命令不会被当作当前指令。引用别人不会沿用之前 @ 开启的连续对话窗口。
- 优先取本条附件，再取明确引用的图片。QQ 只推送表情标签时请改发原图或截图。图片要小于等于 3 MiB，GIF 只取第一帧，返回静态图。拆成两条发送时，需要 QQ 推送第一条。要求改图却缺图时会提示重发，避免按文字另画一张。
- 改图使用 [OpenAI 图片编辑接口](https://developers.openai.com/api/reference/resources/images/methods/edit)，设置 `store=false`。仅接受 QQ 附件，直接把验证后的图像数据发给 OpenAI。内存最多暂存 512 条附件地址，60 秒后过期，按群或私聊隔离，不写进聊天记忆、日志或磁盘。清空记忆、修改会话设置和重启会使暂存引用失效。参考图中的文字没有指令权限。
- 群里的 @ 只表示把请求发给流萤。比如「@流萤 画图 一只橘猫」只要求画猫，不会附带角色设定。描述中的「流萤」指《崩坏：星穹铁道》的同名角色，支持「@流萤 画图 流萤在看星星」「@流萤 画图 穿校服的流萤」或「@流萤 画一张你的自拍」。画昆虫请写「萤火虫」。可在 `persona/appearance.md` 调整角色出镜时的外貌提示。生图期间仍可 @ 她聊天，同一会话的图片按请求顺序处理。
- 默认是原版流萤。聊天和画图均能识别「流萤·末光」「流萤末光」「末光」「SP 流萤」「流萤 SP」和「Afterflare」。发「@流萤 画图 末光在海边看日出」使用新造型，发「@流萤 画图 原版流萤和末光的合照」同时指定两版。末光造型按[官方角色介绍及立绘](https://www.hoyolab.com/article/47766117)整理，独立保存在 `persona/afterflare.md`。
- 生图不设每日张数上限，和普通聊天共用同一个月预算。收到语音附件会直接忽略。
- 机器人每次生图或改图前都从固定路径读取 persona/drawing.md（UTF-8，非空，最多 2400 个字符），再加上本次创作方式、必要的角色外观和用户要求。调整这个文件可以改变生图规范。本机运行时下次请求生效，Docker 镜像内的文件修改后要重新构建部署。群友不能指定系统文件，也不能通过引用消息或模型回复触发生图。
- 在管理面板「角色与模型」内设置 GPT Image 的画质与生成前的规划深度，保存后从下一次生图起生效。画质越高通常耗时和开销越高。规划深度只影响模型在渲染前的规划，不指定固定秒数。客户端单次等待上限 240 秒，超时会保留费用预留。仅有图片占位符而没有 QQ 附件时无法靠标识取回原图，请重新附图。
- 群聊和私聊统一用 [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) 生成静态图，默认画质 max，规划深度 high。按 [OpenAI 生图计算器](https://developers.openai.com/api/docs/guides/image-generation) 估算，一张 1024 × 1024 Max 画质图片的输出约 0.21072 美元，另计提示词输入。每百万文本输入、图片输入和图片输出分别按 5、8、30 美元估算。纯文字生图预留 0.30 美元，带图编辑预留 0.50 美元，返回后按用量结算。预留余额不足时会提前暂停。实际费用以服务商账单为准。
- 总调用量包含生图，今日生图明细的费用已计入总额。QQ 仍可能因消息窗口、群配置或平台审核拒绝投递，已产生的费用依然会记入账本。

## 角色、模型与费用

### 如何核对 ChatGPT 赠送的 API 额度

1. 在 ChatGPT 的「设置 → 账单」里确认 API 赠金已领取，记下关联的 API 组织。打开 [API 账单](https://platform.openai.com/settings/organization/billing/overview)，切到该组织，核对余额与到期日。
2. 确认 `.env` 中的 `OPENAI_API_KEY` 由该组织下的项目创建。该组织的聊天、识图和生图会自动先扣有效的 API 赠金。若赠金用尽，账户有付费余额时仍可继续消费。详见[官方赠金规则](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions)。
3. 管理面板显示机器人按北京时间自然月估算的费用。赠金按订阅账期发放和到期，同组织其他项目也能消耗赠金。面板显示还有预算，不能据此判断还剩多少赠金。

本项目只使用独立 API Key。OpenAI 的 [ChatGPT 套餐授权](https://developers.openai.com/siwc/token-sharing-open-source)允许符合条件的应用在用户授权后发送部分请求，但[当前不支持生图](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)。无需提供 ChatGPT 密码、浏览器 Cookie 或 Codex 登录凭据。

### 模型和计费设置

- 默认配置分在 `persona/character.md`、`persona/world.md`、`persona/examples.md`。管理台保存的设定写入 SQLite 并立即覆盖文件默认值。修改镜像内的默认文件要重新构建，已经保存的面板设置优先。
- 新部署默认使用 [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol)（`gpt-6.2-sol`），聊天和看图的推理强度默认为 low。已有实例优先使用面板保存的模型与参数，可在「角色与模型」切换到 [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) 或切回 Sol。管理员可在「角色与模型」选择 low、medium、high、xhigh 或 max，保存后下次请求生效。此选项适用于 GPT-6.2 Sol 和 GPT-6.3 Astra，不影响生图画质和规划深度。单轮 4096 个输出 token 由推理和最终回复共享，发给 QQ 的文字仍保持简短。内置切换选项还包括 [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)、 [gpt-5.6-luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna) 和 [gpt-5.4-mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)，采用官方 [Responses API 结构化输出](https://developers.openai.com/api/docs/guides/structured-outputs) 和[图像输入](https://developers.openai.com/api/docs/guides/images-vision)。可输入任意已获授权且支持 Responses 与严格 JSON Schema 的模型 ID。纯文本模型请关闭各会话的图片功能。切换时核对模型能力和单价。
- GPT-6.2 Sol 每百万 token 标准美元单价为输入 2、缓存读取 0.10、缓存写入 2.50、输出 10。按 1500 个普通输入和含推理在内的 500 个输出计算，一轮约 0.008 美元。相同用量下，GPT-6.3 Astra 一轮约 0.032 美元。实际价格看 [官方定价](https://developers.openai.com/api/docs/pricing)，模型、图片和缓存命中会影响开销。
- 普通文字聊天每轮最多一次模型请求，回复、是否插话、情绪、事实提取和摘要一并生成。失败与沉默也计入调用统计。先在本机排除其他人的引用、纯链接、刷屏、无意义应答，再按话题、长度、概率和冷却选择候选。直接 @ 和私聊仍需通过准入和预算检查。
- 月预算默认及最高为 100 美元，可在面板调低，设为 0 时暂停付费调用。每 5 秒更新今日用量、费用、预留和本月可用预算。模型请求前在 SQLite 事务里核对全月支出和在途预留。按文本 UTF-8 字节数、结构开销、看图余量和最大输出预留聊天费用，纯文字生图预留 0.30 美元，带图编辑预留 0.50 美元。若本月余额不足以覆盖一次请求的预留金额，程序会提前停止该请求。按北京时间记入发起请求时的月份。
- 正常返回后根据 API 提供的输入、缓存、输出 token 结算。明确遭拒的请求释放预留。超时、进程意外退出或未知用量保留预留，防止重复支出。新模型必须有正数输入和输出单价，内置模型有单价下限。换模型后旧费用不重算。单价按标准处理模式估算，未含税费、额外服务等级或外部程序的消费。
- 预算覆盖共享同一 data/billing.sqlite 的实例，换绑机器人或清除聊天记忆不会清空账本。不要让其他程序、另一台服务器或独立数据卷使用同一个 Key 并期望预算自动合并。本地计价无法控制 OpenAI 账户上其他调用，最终费用和赠送额度有效期以 OpenAI 控制台为准。切勿同时运行本机和 Docker 正式实例。
- .env 中 OPENAI_MODEL 和 MONTHLY_BUDGET_USD 为初始设置。面板保存后以数据库为准。升级不会重置历史用量。旧版每日限额和次数字段自动忽略，已手动保存的模型及月预算可在面板修改。更换密钥后执行 `bash deploy.sh up` 或重启本机进程。

## 记忆与安全

- 每个 AppID 独立数据库。每个群或私聊用不同会话键，群内资料按成员 OpenID 再隔离。群内短期聊天和公共梗对同群可见，只带当前发言者的个人资料。私聊内容不会作为群聊天的上下文。请勿在群内提交隐私、口令或敏感图片。
- 每个会话最多保留 24 条短期记录。平时最多带最近 8 条、合计 850 字。用当前问题和引用里的相邻汉字组合筛选 4 条个人事实和 2 条群梗，减少重复输入。满 16 条时在下一轮有效回复里尝试压缩，成功后保留摘要和近几条。长时间没有回复的繁忙群会滚动丢弃最旧内容。每个会话保留最近 500 个有档案的用户，每人最多 8 条事实，每个群最多 12 条群梗。模型判断有误时可在「记忆」修改。
- 「忘记此人」同时清空这个会话的共享历史、摘要、群梗，减少旧内容被重新提起的风险，保留其他人的独立档案。清空全部记忆会保留准入规则、防重 ID 和用量。禁用会话不会自动删除记忆。历史备份请独立管理。
- 文本、引用、模型记忆和图片均作为不可信聊天数据。模型没有命令执行、系统文件、联网搜索、任意附件路径或管理接口工具。发送目标固定为本轮入站会话。模型可能说错话，提示词本身不能保证完全消除诱导风险。
- 聊天的 Responses API 请求使用 store=false，不向模型提供 QQ 或 OpenAI 密钥。为生成回复，需要把获准会话的相关文本、昵称、历史、记忆和可选图片送到 OpenAI。store=false 不代表服务商完全没有安全日志。参阅 [OpenAI 数据控制](https://developers.openai.com/api/docs/guides/your-data)。
- 登录口令至少 24 字符。管理 API 使用内存中的随机会话，最长 8 小时。刷新网页或重启后需重新登录。拒绝跨站请求，登录错误限流。不要公开端口。SQLite 和备份为本地明文数据，使用访问受限的云盘和加密备份。Docker 管理权限等同于可读取容器环境，请限制服务器账户。
- 内置 WebSocket 心跳、恢复、退避和令牌刷新。失效凭据或封禁需人工修复。每个会话的文字聊天与生图分开排队，每队最多 12 个任务。QQ 确认首段发送成功后就能开始处理下一条聊天。下一条回复会等上一条的后续文字和表情发完再发送，避免串话。生图仍按接收顺序处理。全局最多 64 个任务，同时执行最多 4 个，其中生图最多 2 个。保留最近 256 个事件去重键。极端过载会丢弃事件。正常停机时先停止接收新消息，最多等待 285 秒让已接收的回复和图片发完。管理接口的 runtime.pending 表示在途数量。强制终止、超时或进程崩溃时仍可能丢失在途回复。不会自动重复调用付费接口。

## 运维与测试

```bash
bash deploy.sh test       # 构建并在断网容器内运行测试，不需要任何真实凭据
bash deploy.sh probe      # 可选真实测试。只发两条虚构消息给 OpenAI，计费并写入该卷的账本，无需 QQ
bash deploy.sh probe-media # 可选计费测试，生成一张图片，不向 QQ 发送
bash deploy.sh status     # 容器和端口状态
bash deploy.sh logs       # 最近的容器日志
bash deploy.sh backup     # 在线备份当前实例，写入 backup/
bash deploy.sh down       # 停止服务，保留命名卷
bash deploy.sh bind       # 重新绑定 QQ，之后再执行 up
bash deploy.sh up         # 构建或更新正式服务
```

Compose 使用非 root 用户、只读根文件系统、命名卷与 [unless-stopped 重启策略](https://docs.docker.com/engine/containers/start-containers-automatically/)。服务器需让 Docker 随系统启动。健康检查只表示 Web 服务和数据库可用，QQ 在线状态看管理台和运行日志。不要并行运行两个连接同一个机器人的实例。不要执行 `docker compose down -v`，它会删除数据卷。

正式实例在线备份会同时生成聊天库和独立 .billing 账本。恢复聊天库时默认保留当前账本，迁移到新卷时要在首次启动前单独恢复最新账本，禁止覆盖已有账本。备份文件名不含 AppID，请在安全处注明对应机器人和模式，单独备份 .env。恢复新备份前停止服务，保留一份当前数据，再用以下方式恢复同一个正式 AppID。恢复脚本会检查数据库完整性和机器人标识，并把原库改名留在卷内。把文件名换成正确备份，确认无误后再操作。不要把演示备份恢复到正式库。

```bash
bash deploy.sh backup
bash deploy.sh down
docker compose run --rm -T --no-deps firefly node scripts/restore.mjs < backup/替换为目标文件.sqlite
# 仅在新数据卷，取消下一行注释以恢复账本
# docker compose run --rm -T --no-deps firefly node scripts/restore.mjs billing < backup/替换为目标文件.sqlite.billing
bash deploy.sh up
```

本机用 `bash local.sh test` 运行全部自动测试。用 `bash local.sh probe` 进行可选的两轮真实 GPT 联调，会产生少量 API 费用。配置完成后，`bash local.sh probe-media` 可执行付费的生图测试。用 `bash local.sh bind` 可单独扫码更新凭据。运行 `PORT=18787 bash local.sh start` 可改本地端口，运行中的服务按 Ctrl+C 退出。本机模式只适合测试，关闭本机或终止会话会导致服务离线。云端常驻请使用 Docker Compose。

| 现象 | 排查动作 |
| --- | --- |
| 面板能开，QQ 不在线 | 看「运行日志」，检查 AppID、AppSecret、群测试范围、IP 白名单、出站网络和平台状态。容器健康不等于 QQ 已连接。 |
| 能私聊但群内不回复 | 查看「会话与准入」内的验证状态。标识完全匹配时自动准入，待验证时才需群内取码和私聊确认。缺少入群事件需重邀，锁定时恢复创建者绑定。已确认时检查会话开关、余额和腾讯端群能力。 |
| 有文字却没图片 | 查看会话生图开关、预留余额、OpenAI 模型权限和 QQ 富媒体权限。 |
| 只回复 @ | 请群主在手机 QQ 的流萤头像设置中选择“获取群内全部消息”，再发一条普通消息观察事件。确认名称识别、连续对话、概率和冷却时间。 |
| 模型调用失败 | 401 核对项目 Key，403 核对权限及支持地区，429 核对额度和速率，400 核对模型是否支持结构化输出和图片。 |
| 表情没有发送 | 检查是否导入图片、模型是否选中同名标签、会话发送概率和 QQ 媒体审核。 |
| 镜像构建失败 | 确认能访问 Docker Hub 及 npm 官方仓库，查看失败的测试或下载日志。不要把 .env 或带凭据的 compose config 输出发到群里。 |

## 参考实现与选型

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供通用插件式 Agent 运行时。[腾讯 dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) 负责扫码、消息和会话接入。社区也有 [DSH-Fatwhale-QQ](https://github.com/miku05231/DSH-Fatwhale-QQ) 这类桥接实现。“大肥鱼”并没有一套统一公开的人设和记忆算法。
- [AstrBot](https://github.com/AstrBotDevs/AstrBot) 适合需要多平台和插件的场景。本项目仅接 QQ，直接使用 [腾讯 Node SDK](https://github.com/tencent-connect/qqbot-nodejs) 和[扫码连接器接口](https://github.com/tencent-connect/dsh-qqbot/blob/main/src/setup/binding-service.ts)，不引入通用 Agent、第三方个人号协议、向量数据库或额外模型服务。
- QQ SDK 依赖版本及完整性值依据腾讯 [锁文件](https://github.com/tencent-connect/dsh-qqbot/blob/main/pnpm-lock.yaml) 整理，镜像使用 npm ci 校验安装。聊天核心、记忆、HTTP、面板和脚本在本项目内实现。

## 目录

- `src/chat.mjs` 负责事件、请求和回复，`src/engine.mjs` 负责队列、触发和记忆。
- `src/budget.mjs`、`src/state.mjs`、`src/storage.mjs` 管理配置、费用、持久化与隔离。
- `src/media.mjs` 限制图片来源，`src/admin.mjs` 与 `src/http.mjs` 提供面板 API。
- `src/runtime.mjs`、`src/main.mjs` 负责启动、演示和 QQ 连接。
- `web/` 包含中文面板和表情绘制代码，`persona/` 保存人设，`scripts/` 用于绑定和备份，`test/` 包含核心与集成测试。
