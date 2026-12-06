# 企业关系管理方案（v4.1）

> 状态：讨论稿，确认后再改 UI 和数据。
> 视角：我们是 SaaS 供应商，服务真实的大型企业客户。

---

## 1. 我们解决什么问题

客户以外，大企业的命运还取决于一批外部的人和机构：政府、监管、媒体、投资人、行业协会、学术界、社区、工会、有分量的个人。
这些关系现在散落在每个高管、每个地方团队的手机、邮箱和 Excel 里，人一走关系就丢了，总部也看不到整体。

**产品要做到四件事：**
1. **集中**：公司所有对外关系放进一个库，变成公司资产
2. **看清**：认识谁、对方在什么位置、关系多深、对我们什么态度
3. **找缺口**：该认识的人里还缺谁，哪些关键关系没人维护
4. **分级管理**：总部、区域、地方各看各的，层层汇总，不越权

---

## 2. 组织与权限：HQ → Region → Office

这是产品的核心机制，所有字段和看板都建立在它上面。

### 2.1 三级组织

```
HQ（总部）
 ├── Region（区域，例如 California、Texas、Mid-Atlantic…）
 │     ├── Office（地方办公室，例如 Los Angeles Office、San Diego Office）
 │     └── Office
 └── Region
       └── Office
```

区域和办公室由客户自己配置，与公司的实际组织架构一致。

### 2.2 每条关系都落在一个 Office

- 每条关系有一个 **Office** 字段，表示它**归属哪个办公室**，默认等于负责人（Owner）所在的办公室
- 总部团队（政府事务、公关、投资者关系、高管）维护的关系，归属 **HQ**，例如联邦官员、全国媒体、大股东
- 区域团队维护的关系，归属该 **Region** 本级
- Office 决定这条关系**谁能看到**，以及它计入**哪个区域、哪个办公室的看板**

### 2.3 谁能看到什么

| 角色 | 能看到 |
| --- | --- |
| **HQ** | 全部关系：HQ 本级 + 所有 Region + 所有 Office |
| **Region** | 本区域本级 + 本区域下所有 Office |
| **Local** | 只有自己所在的 Office |

- 不需要再单独设置「可见范围」，**Office 就是可见范围**
- 看板同样按这个逻辑汇总：Local 看自己办公室的看板，Region 看本区域的汇总，HQ 看全国

### 2.4 跨办公室的情况

一位州长可能同时和区域负责人、总部 CEO 都有关系。规则如下：
- 这条关系只归属一个 Office（主负责人所在的办公室）
- 其他认识他的同事作为 **Connection** 挂在这条关系上（见第 3 节）
- 上级本来就能看到下级的关系；下级只能看到自己参与的那条 Connection，看不到其他人

---

## 3. 数据模型

```
Organization（机构）
   └── Contact（联系人）── 归属 Office
          ├── Connection（我方某人 ↔ 此人，各自的强度）
          └── Interaction（互动记录：会议、电话、活动、礼品…）
Target（目标：每个 HQ / Region / Office 应该覆盖的机构）
```

| 实体 | 关键字段 |
| --- | --- |
| **Organization** | 名称、Type、地点、上级机构、官网 |
| **Contact** | 姓名、职位、Level、所属机构、地点、**Office**、Stance、Focus areas、助理 / 日程秘书、联系方式、职位履历、标签 |
| **Connection** | 我方人员、Relationship 强度、角色（Owner / Support / Sponsor） |
| **Interaction** | 日期、类型、双方参与人、相关 Focus areas、纪要、下一步、合规标记、礼品金额 |
| **Target** | 应覆盖的机构、归属 Office、原因、要求的最低强度 |

**关键原则：**
- **关系强度记在「我方某人 ↔ 对方」上**。同一位参议员，CEO 是 Trusted，DC 团队经理只是 Met。列表显示我方最强的那条。
- **Type 挂在机构上**，联系人继承，不用每个人重复选。
- 对方换工作时，更新机构，系统自动保留职位履历，关系不丢。

---

## 4. 字段与标签

### 4.0 标签长度规则

- 列表、卡片上的 tag 最多 **12 个字符**
- 全称和说明放在 tooltip、筛选面板和详情页
- 管理员新增分类时，必须同时填写「短名」（≤12 字符）和「全称」

### 4.1 Type — 20 类，5 个大组（可配置）

更细的区分（如招商局、商会、行业媒体）交给 Focus areas 和机构名称，不再单独成类。

| 大组 | 短名 | 全称 | 包括 |
| --- | --- | --- | --- |
| **Government** | `Federal` | Federal Executive | 白宫、联邦部委（Commerce、Energy、Defense…） |
| | `Congress` | U.S. Congress | 参众议员、委员会及其幕僚 |
| | `Regulator` | Regulatory Agencies | SEC、FTC、FCC、FDA、EPA、州公用事业委员会 |
| | `State Gov` | State Government | 州长办公室、州议会、州级部门、州招商机构 |
| | `Local Gov` | Local Government | 市长、市县议会、规划许可部门、地方招商局 |
| | `Foreign Gov` | Foreign Government | 外国政府、使领馆、国际组织 |
| **Media** | `Media` | News & Trade Media | 全国、商业、行业、地方媒体，电视、电台 |
| | `Creator` | Creators & KOLs | 博主、YouTuber、播客、Newsletter 作者 |
| **Business** | `Association` | Associations | 行业协会、商会、标准组织、产业联盟 |
| | `Investor` | Investors | 机构股东、基金、投行 |
| | `Analyst` | Analysts & Ratings | 卖方分析师、研究机构、评级机构、代理投票顾问 |
| | `Partner` | Business Partners | 战略伙伴、核心供应商、同行 |
| | `Advisor` | Advisors & Agencies | 律所、咨询、公关、游说公司 |
| | `Utility` | Utilities | 电力、水务、燃气公司 |
| **Society** | `Academia` | Universities & Schools | 大学、实验室、社区大学 |
| | `Think Tank` | Think Tanks | 智库、政策研究机构 |
| | `NGO` | NGOs & Foundations | 倡导组织、基金会、慈善机构 |
| | `Community` | Community Groups | 社区组织、居民团体、地方团体 |
| | `Labor` | Labor Unions | 工会及其地方分会 |
| **People** | `Individual` | Notable Individuals | 名人、运动员、前官员、企业家（无机构的个人） |
| — | `Other` | Other | 兜底 |

看板默认按 5 个大组展示，点开再看细类。

### 4.2 Level — 对方在他机构里的位置（固定 5 级）

| 短名 | 全称 | 政府 | 媒体 | 企业 / 基金 / 协会 |
| --- | --- | --- | --- | --- |
| `Exec` | Executive | 州长、部长、参议员、市长 | 主编、出版人 | CEO、CIO、协会主席 |
| `Senior` | Senior Leadership | 副部长、幕僚长、委员会主席 | 副主编、分社社长 | C-suite、合伙人 |
| `Director` | Director | 司局长、委员会幕僚主任 | 资深记者、专栏作者 | VP、Director、基金经理 |
| `Manager` | Manager | 项目主管、立法助理 | 跑口记者 | 经理、分析师 |
| `Staff` | Staff | 工作人员、日程秘书 | 编辑助理、制片 | 专员、助理 |

`Exec` 和 `Senior` 自动算作**关键联系人（Key contact）**。

### 4.3 Relationship — 我方某人 ↔ 对方的强度（固定 5 级）

| 列表显示 | 全称 | 判断标准 |
| --- | --- | --- |
| `○○○○ None` | No contact | 想认识，还没接触过 |
| `●○○○ Met` | Acquaintance | 见过面，他记得我们 |
| `●●○○ Working` | Working relationship | 有工作往来，约会议他会见 |
| `●●●○ Trusted` | Trusted | 能直接打电话，会坦诚分享信息 |
| `●●●● Advocate` | Advocate | 会主动替我们说话、引荐、背书 |

- 系统根据互动记录给出建议值，人工确认
- 「最近有没有联系」单独看 Last contact：Key contact 超过 60 天、其他超过 120 天标黄（可配置）

### 4.4 Stance — 对方对我们的态度（固定）

| 显示 | 全称 |
| --- | --- |
| 🟢 `Ally` | Supportive |
| ⚪ `Neutral` | Neutral |
| 🔴 `Critic` | Critical |
| — | Unknown（默认） |

列表上只显示名字旁的圆点，hover 显示文字。可选：按 Focus area 分别打。

### 4.5 Focus areas — 领域（多选，可配置，按行业出模板）

科技 / 半导体模板：

| 分组 | 短名 | 全称 |
| --- | --- | --- |
| 政策 | `AI Policy` | AI Policy & Regulation |
| | `Export` | Export Controls |
| | `Trade` | Trade & Tariffs |
| | `Tax` | Tax & Incentives |
| | `Antitrust` | Antitrust & Competition |
| | `Privacy` | Privacy & Data Protection |
| | `Security` | National & Cyber Security |
| 运营 | `Chips` | Semiconductors |
| | `Data Centers` | Data Centers |
| | `Energy` | Energy & Utilities |
| | `Environment` | Water & Environment |
| | `Permits` | Permitting & Land Use |
| | `Supply Chain` | Supply Chain |
| 人 | `Workforce` | Workforce & Immigration |
| | `Labor` | Labor Relations |
| | `STEM` | STEM Education |
| 公司 | `Finance` | Capital Markets |
| | `ESG` | ESG & Sustainability |
| | `Reputation` | Brand & Reputation |
| | `Crisis` | Crisis Response |

列表最多显示 2 个，多出显示「+3」。

### 4.6 其他字段

| 字段 | 取值 | 说明 |
| --- | --- | --- |
| **Office** | `HQ` · 各 Region · 各 Office（如 `LA Office`） | 关系归属，决定可见范围和看板归属。默认 = 负责人所在办公室 |
| **Location** | 州 / 城市 | 对方在哪里，用于热力图。与 Office 不同：HQ 维护的联邦官员，Location 是 Washington, DC |
| **Connection role** | `Owner` · `Support` · `Sponsor` | 主负责人 / 协助维护 / 我方高管背书人 |
| **Interaction type** | `Meeting` · `Call` · `Email` · `Event` · `Meal` · `Gift` · `Site Visit` | 互动记录类型 |
| **Compliance** | `Lobbying` · `Gift $` · `Foreign Official` | 互动记录上的合规标记，可导出给法务 |
| **Tags** | 自由添加，如 `Speaker` · `Crisis List` | 团队自定义 |

已去掉：联系状态（Status）、可见范围（Visibility，由 Office 代替）、我方团队（Function）。

---

## 5. 页面

### 5.1 Relationships 列表（10 列）

| Contact | Organization | Type | Level | Relationship | Focus | Location | Office | Owner | Last contact |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Sarah Kim 🟢<br>Chief of Staff | Office of the Governor of Arizona | `State Gov` | Senior | ●●●○ Trusted | `Permits` `Tax` | Phoenix, AZ | Phoenix Office | Daniel Brooks +2 | 3d ago |
| Mark Ellis ⚪<br>Senior Reporter | Bloomberg | `Media` | Director | ●●○○ Working | `Chips` `Export` | New York, NY | HQ | Emily Chen | 2w ago |

- 名字旁的圆点是 Stance
- Local 用户看不到 Office 列（只有一个值）；Region 用户看到本区域下的 Office
- 筛选：Type、Level、Relationship、Stance、Focus、Location、Office（按权限显示）、Owner、Key contact only

### 5.2 联系人详情

基本信息 → 我方谁认识他（每人一行：姓名、所在 Office、强度、角色） → 互动时间线 → 职位履历 → 助理 / 日程秘书 → Stance 与 Focus areas → 合规记录

### 5.3 Dashboard（热力图下面两个看板不动）

三个层级用同一套看板，数据范围按权限自动切换（HQ = 全国，Region = 本区域，Local = 本办公室）。

**Relationship Mix**
- 左：按 5 个大组的分布，可展开到细类
- 右：**Level × Relationship 方格**（5 × 5），重点看 Exec / Senior 却只有 None / Met 的那一格
- 可按 Focus area 切换

**Target Coverage**
- 目标清单按层级设定：HQ 设全国性目标（联邦机构、全国媒体、大股东），各 Region / Office 设本地目标（州长办公室、市政府、地方媒体、电力公司、工会）
- 每个大组一张卡：`已覆盖 / 目标数`，例如 Government 31 / 48
- 覆盖标准：至少一条关系达到 Working
- HQ 视角下可按 Region 排名，看哪个区域缺口最大

---

## 6. Demo 设定

> **Helix Dynamics**（虚构）：AI 芯片与数据中心公司，纳斯达克上市。总部 San Jose, CA，华盛顿设政府事务团队；晶圆厂在 Arizona、Texas，数据中心在 Ohio、Virginia。

- 沿用现有的 15 个 Region 和各地 Office
- HQ 本级持有联邦、国会、全国媒体、投资人、智库关系
- 有工厂和数据中心的区域（Mountain West / Phoenix、Texas、Great Lakes / Columbus、Mid-Atlantic）关系最密，州政府、招商局、电力公司、工会、社区都有数据

---

## 7. 待确认

1. ~~权限~~ 已确认：HQ 本级、Region 本级都可直接持有关系；跨 Office、跨 Region 互不可见；HQ 看全部
2. ~~Type 类别数~~ 已定：20 类、5 个大组
3. ~~跨办公室 Connection~~ 已确认：下级只能看到自己参与的那条
