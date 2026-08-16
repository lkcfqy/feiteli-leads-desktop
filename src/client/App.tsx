import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  DashboardData,
  AppSettings,
  AppSettingsUpdate,
  DiscoveryConfig,
  DiscoveryMode,
  DiscoveryProductFocus,
  DiscoveryRun,
  DiscoveryRunResult,
  DiscoverySegment,
  Draft,
  DraftKind,
  FreeSearchEngine,
  FreeSearchPlan,
  Lead,
  LeadInput,
  LeadStatus,
  Suppression,
} from "../shared/types";
import { api, backupDatabase, downloadExport, getToken, openExternalUrl, parseCsv, restoreDatabase } from "./api";

type View = "dashboard" | "discover" | "leads" | "review" | "import" | "playbook" | "suppressions" | "settings";

interface SessionData {
  authenticated: boolean;
  sender: {
    companyName: string;
    website: string;
    name: string;
    title: string;
    email: string;
    whatsapp: string;
  };
  productPositioning: {
    primary: string;
    categories: string[];
    targetSegments: string[];
  };
}

const EMPTY_DASHBOARD: DashboardData = {
  totals: {
    all: 0,
    highFit: 0,
    draftReady: 0,
    contacted: 0,
    positive: 0,
    dueFollowUps: 0,
    suppressed: 0,
  },
  pipeline: [],
  priorityLeads: [],
  recentActivities: [],
};

const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "待调研",
  researched: "已调研",
  qualified: "已筛选",
  draft_ready: "待审核",
  approved: "已批准",
  contacted: "已联系",
  replied: "已回复",
  positive: "积极意向",
  nurture: "后续培育",
  disqualified: "不匹配",
  suppressed: "已退订",
};

const TYPE_LABELS: Record<string, string> = {
  "importer-distributor": "进口商 / 经销商",
  "private-label-brand": "自有品牌 / OEM",
  "commercial-project-supplier": "商业项目供应商",
  "fitness-equipment-retailer": "健身器材零售商",
  "gym-operator": "健身房运营方",
  "competitor-manufacturer": "同行制造商",
  unclassified: "待识别",
};

const NAV: Array<{ id: View; label: string; icon: IconName }> = [
  { id: "dashboard", label: "增长总览", icon: "grid" },
  { id: "discover", label: "一键找客户", icon: "search" },
  { id: "leads", label: "客户线索", icon: "users" },
  { id: "review", label: "邮件审核", icon: "mail" },
  { id: "import", label: "导入客户", icon: "upload" },
  { id: "playbook", label: "市场打法", icon: "target" },
  { id: "suppressions", label: "退订名单", icon: "shield" },
  { id: "settings", label: "软件设置", icon: "settings" },
];

type IconName =
  | "grid"
  | "users"
  | "mail"
  | "upload"
  | "target"
  | "shield"
  | "plus"
  | "search"
  | "refresh"
  | "external"
  | "copy"
  | "check"
  | "menu"
  | "x"
  | "download"
  | "spark"
  | "settings";

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
    upload: <><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 21h14a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2"/></>,
    target: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    refresh: <><path d="M20 11a8 8 0 1 0-2.34 5.66"/><path d="M20 4v7h-7"/></>,
    external: <><path d="M14 3h7v7M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></>,
    copy: <><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16"/></>,
    x: <path d="m6 6 12 12M18 6 6 18"/>,
    download: <><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></>,
    spark: <><path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.1.38.32.72.6 1 .3.28.68.42 1.1.4h.09v4h-.09c-.42-.02-.8.12-1.1.4-.28.28-.5.62-.6 1Z"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function LocalStart({ onSuccess }: { onSuccess: (session: SessionData) => void }) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function start() {
    setLoading(true);
    setError("");
    try {
      onSuccess(await api<SessionData>("/api/session"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "本地服务启动失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-brand-panel">
        <img src="./feiteli-logo-light.svg" alt="FEITELI" />
        <div className="login-brand-copy">
          <span className="eyebrow light">EXPORT GROWTH DESK</span>
          <h1>把客户名单，变成<br />可执行的成交机会。</h1>
          <p>高匹配客户优先 · 有证据的个性化触达 · 人工审核后发送</p>
        </div>
        <div className="login-proof">
          <span>67</span>
          <p>个在售产品，围绕商业自由力量区构建精准采购方案</p>
        </div>
      </section>
      <section className="login-form-panel">
        <div className="login-card">
          <div className="login-mark"><Icon name="shield" size={24} /></div>
          <span className="eyebrow">LOCAL DESKTOP WORKSPACE</span>
          <h2>打开本地获客系统</h2>
          <p>客户资料只保存在这台电脑中。本软件不连接您的网站后台。</p>
          {error && <div className="form-error">{error}</div>}
          <button type="button" className="button primary full" disabled={loading} onClick={() => void start()}>
            {loading ? "正在启动…" : "重新打开"}
          </button>
          <small>系统不会自动群发；所有开发信都由您本人审核和发送。</small>
        </div>
      </section>
    </main>
  );
}

function MetricCard({ label, value, detail, tone }: { label: string; value: number; detail: string; tone?: string }) {
  return (
    <article className={`metric-card ${tone ?? ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function TierBadge({ tier, score }: Pick<Lead, "tier" | "score">) {
  return <span className={`tier-badge ${tier}`}>{tier === "high" ? "高匹配" : tier === "medium" ? "中匹配" : tier === "low" ? "低匹配" : "待评分"}<b>{score}</b></span>;
}

function StatusBadge({ status }: { status: LeadStatus }) {
  return <span className={`status-badge status-${status}`}>{STATUS_LABELS[status]}</span>;
}

function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon name="target" size={28} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

function LeadTable({ leads, onSelect }: { leads: Lead[]; onSelect: (id: string) => void }) {
  if (!leads.length) return <EmptyState title="还没有符合条件的客户" text="添加公司网址或导入 CSV 后，系统会在这里按匹配度排序。" />;
  return (
    <div className="table-wrap">
      <table className="lead-table">
        <thead><tr><th>公司</th><th>市场 / 类型</th><th>公开联系方式</th><th>产品匹配</th><th>匹配度</th><th>状态</th></tr></thead>
        <tbody>
          {leads.map((lead) => (
            <tr key={lead.id} onClick={() => onSelect(lead.id)}>
              <td><strong>{lead.companyName}</strong><small>{lead.domain}</small></td>
              <td><span>{lead.country || "市场待补充"}</span><small>{TYPE_LABELS[lead.companyType] ?? lead.companyType}</small></td>
              <td><strong className="contact-value">{lead.contactEmail || lead.contactPhone || "待提取"}</strong><small>{lead.contactWhatsapp ? "已发现 WhatsApp" : lead.contactPageUrl ? "有公开联系页" : "点击查看详情"}</small></td>
              <td><div className="mini-tags">{lead.productMatches.slice(0, 2).map((item) => <span key={item}>{item}</span>)}{lead.productMatches.length === 0 && <small>调研后生成</small>}</div></td>
              <td><TierBadge tier={lead.tier} score={lead.score} /></td>
              <td><StatusBadge status={lead.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DashboardView({ data, onSelect, onSeed, onDiscover, seeding }: { data: DashboardData; onSelect: (id: string) => void; onSeed: () => void; onDiscover: () => void; seeding: boolean }) {
  const responseRate = data.totals.contacted > 0
    ? Math.round(((data.totals.positive + (data.pipeline.find((item) => item.status === "replied")?.count ?? 0)) / data.totals.contacted) * 100)
    : 0;
  return (
    <>
      <header className="page-heading">
        <div><span className="eyebrow">PIPELINE OVERVIEW</span><h1>增长总览</h1><p>先把精力放在最可能采购 FEITELI 自由力量产品的公司。</p></div>
        <div className="heading-actions"><button className="button primary" onClick={onDiscover}><Icon name="search" />今天一键找客户</button><div className="heading-chip"><span className="pulse" /> 启动软件后自动准备到期跟进</div></div>
      </header>
      <section className="metric-grid">
        <MetricCard label="全部线索" value={data.totals.all} detail="已进入私有客户库" />
        <MetricCard label="高匹配客户" value={data.totals.highFit} detail="优先研究与报价" tone="navy" />
        <MetricCard label="待审核草稿" value={data.totals.draftReady} detail="人工确认后再发送" tone="orange" />
        <MetricCard label="积极意向" value={data.totals.positive} detail={`当前回复转化 ${responseRate}%`} tone="green" />
      </section>
      <section className="dashboard-split">
        <article className="panel pipeline-panel">
          <div className="panel-heading"><div><span className="eyebrow">PRIORITY QUEUE</span><h2>今日优先客户</h2></div><span>{data.priorityLeads.length} 家</span></div>
          {data.priorityLeads.length ? (
            <div className="priority-list">
              {data.priorityLeads.map((lead, index) => (
                <button key={lead.id} className="priority-row" onClick={() => onSelect(lead.id)}>
                  <span className="priority-number">{String(index + 1).padStart(2, "0")}</span>
                  <span className="priority-company"><strong>{lead.companyName}</strong><small>{lead.country || lead.domain}</small></span>
                  <TierBadge tier={lead.tier} score={lead.score} />
                  <StatusBadge status={lead.status} />
                  <span className="arrow">→</span>
                </button>
              ))}
            </div>
          ) : <EmptyState title="客户库还是空的" text="先加载三条虚构演示线索体验完整流程，或直接导入你的真实目标公司。" action={<button className="button secondary" onClick={onSeed} disabled={seeding}>{seeding ? "正在载入…" : "载入演示数据"}</button>} />}
        </article>
        <aside className="panel action-panel">
          <div className="panel-heading"><div><span className="eyebrow">NEXT ACTIONS</span><h2>需要你处理</h2></div></div>
          <div className="action-stat"><span>01</span><div><strong>{data.totals.draftReady} 封草稿待审核</strong><p>确认对方业务相关性和收件邮箱</p></div></div>
          <div className="action-stat"><span>02</span><div><strong>{data.totals.dueFollowUps} 个跟进已到期</strong><p>系统只准备草稿，不会自动发送</p></div></div>
          <div className="action-stat"><span>03</span><div><strong>{data.totals.suppressed} 条退订记录</strong><p>发送前会自动拦截邮箱和域名</p></div></div>
          <div className="quality-note"><Icon name="spark" size={20} /><p><b>质量规则</b> 首封邮件不带附件，只问是否需要精简画册和按重量区间报价。</p></div>
        </aside>
      </section>
    </>
  );
}

function LeadsView({ leads, onSelect, onAdd, onExport }: { leads: Lead[]; onSelect: (id: string) => void; onAdd: () => void; onExport: () => void }) {
  const [query, setQuery] = useState("");
  const [tier, setTier] = useState("all");
  const [status, setStatus] = useState("all");
  const visible = useMemo(() => leads.filter((lead) => {
    const haystack = `${lead.companyName} ${lead.domain} ${lead.country} ${lead.contactEmail}`.toLowerCase();
    return haystack.includes(query.toLowerCase()) && (tier === "all" || lead.tier === tier) && (status === "all" || lead.status === status);
  }), [leads, query, tier, status]);
  return (
    <>
      <header className="page-heading with-actions">
        <div><span className="eyebrow">ACCOUNT LIST</span><h1>客户线索</h1><p>{leads.length} 家公司，按产品和渠道匹配度排序。</p></div>
        <div className="heading-actions"><button className="button ghost" onClick={onExport}><Icon name="download" />导出 CSV</button><button className="button primary" onClick={onAdd}><Icon name="plus" />添加公司</button></div>
      </header>
      <section className="panel table-panel">
        <div className="filters">
          <label className="search-field"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索公司、域名、国家或邮箱" /></label>
          <select value={tier} onChange={(event) => setTier(event.target.value)}><option value="all">全部匹配度</option><option value="high">高匹配</option><option value="medium">中匹配</option><option value="low">低匹配</option><option value="unscored">待评分</option></select>
          <select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">全部状态</option>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <span className="result-count">显示 {visible.length} / {leads.length}</span>
        </div>
        <LeadTable leads={visible} onSelect={onSelect} />
      </section>
    </>
  );
}

function ReviewView({ leads, onSelect }: { leads: Lead[]; onSelect: (id: string) => void }) {
  const review = leads.filter((lead) => lead.status === "draft_ready" || lead.status === "approved" || (lead.nextFollowUpAt && new Date(lead.nextFollowUpAt) <= new Date()));
  return (
    <>
      <header className="page-heading"><div><span className="eyebrow">HUMAN REVIEW</span><h1>邮件审核</h1><p>所有邮件都在这里人工确认；系统不会绕过你自动发送。</p></div></header>
      <section className="review-banner"><div className="review-banner-icon"><Icon name="shield" size={26} /></div><div><strong>发送前检查三件事</strong><p>公司确实销售自由力量产品 · 使用公开业务邮箱 · 开头依据网站真实内容，不虚构关系。</p></div></section>
      <section className="panel table-panel"><LeadTable leads={review} onSelect={onSelect} /></section>
    </>
  );
}

function AddLeadModal({ onClose, onCreated }: { onClose: () => void; onCreated: (lead: Lead) => void }) {
  const [form, setForm] = useState<LeadInput>({ companyName: "", website: "", country: "", contactName: "", contactRole: "", contactEmail: "", notes: "", source: "manual" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  function update(key: keyof LeadInput, value: string) { setForm((current) => ({ ...current, [key]: value })); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    try { onCreated(await api<Lead>("/api/leads", { method: "POST", body: form })); }
    catch (err) { setError(err instanceof Error ? err.message : "添加失败"); }
    finally { setLoading(false); }
  }
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-heading"><div><span className="eyebrow">NEW ACCOUNT</span><h2>添加目标公司</h2></div><button type="button" className="icon-button" onClick={onClose}><Icon name="x" /></button></div>
        <div className="form-grid">
          <label className="span-2">公司名称<input value={form.companyName} onChange={(e) => update("companyName", e.target.value)} placeholder="例如：ABC Fitness Distribution" required /></label>
          <label className="span-2">公司网站<input value={form.website} onChange={(e) => update("website", e.target.value)} placeholder="https://company.com" required /></label>
          <label>国家 / 地区<input value={form.country} onChange={(e) => update("country", e.target.value)} placeholder="United Kingdom" /></label>
          <label>联系人<input value={form.contactName} onChange={(e) => update("contactName", e.target.value)} placeholder="公开联系人，可留空" /></label>
          <label>职位<input value={form.contactRole} onChange={(e) => update("contactRole", e.target.value)} placeholder="Purchasing Manager" /></label>
          <label>业务邮箱<input type="email" value={form.contactEmail} onChange={(e) => update("contactEmail", e.target.value)} placeholder="sales@company.com" /></label>
          <label className="span-2">备注<textarea rows={3} value={form.notes} onChange={(e) => update("notes", e.target.value)} placeholder="来源、展会、已知采购方向等" /></label>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions"><button type="button" className="button ghost" onClick={onClose}>取消</button><button className="button primary" disabled={loading}>{loading ? "保存中…" : "保存并进入调研"}</button></div>
      </form>
    </div>
  );
}

function ImportView({ onImported }: { onImported: () => void }) {
  const [csv, setCsv] = useState("company_name,website,country,contact_name,contact_role,contact_email,notes\n");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped: number; errors: string[] } | null>(null);
  const [error, setError] = useState("");
  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return; setCsv(await file.text());
  }
  async function submit() {
    setLoading(true); setError(""); setResult(null);
    try {
      const rows = parseCsv(csv);
      if (!rows.length) throw new Error("CSV 中没有可导入的数据行。");
      const leads: LeadInput[] = rows.map((row) => ({
        companyName: row.company_name || row.company || row.name || "",
        website: row.website || row.domain || row.url || "",
        country: row.country || row.market || "",
        market: row.market || "",
        contactName: row.contact_name || row.contact || "",
        contactRole: row.contact_role || row.role || row.title || "",
        contactEmail: row.contact_email || row.email || "",
        notes: row.notes || "",
        source: row.source || "csv",
      }));
      const response = await api<{ imported: number; skipped: number; errors: string[] }>("/api/leads/import", { method: "POST", body: { leads } });
      setResult(response); onImported();
    } catch (err) { setError(err instanceof Error ? err.message : "导入失败"); }
    finally { setLoading(false); }
  }
  function template() {
    const content = "company_name,website,country,contact_name,contact_role,contact_email,notes\r\nABC Fitness,https://example-company.com,United Kingdom,,,sales@example-company.com,Distributor lead";
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "feiteli-lead-import-template.csv"; anchor.click(); URL.revokeObjectURL(url);
  }
  return (
    <>
      <header className="page-heading with-actions"><div><span className="eyebrow">BULK INTAKE</span><h1>导入客户</h1><p>一次最多 250 家；相同域名会更新资料，不会重复建档。</p></div><button className="button ghost" onClick={template}><Icon name="download" />下载模板</button></header>
      <section className="import-layout">
        <article className="panel import-panel">
          <div className="drop-zone"><Icon name="upload" size={28} /><strong>选择 CSV 文件</strong><p>也可以直接把表格内容粘贴到下方</p><label className="button secondary file-button">选择文件<input type="file" accept=".csv,text/csv" onChange={handleFile} /></label></div>
          <label className="csv-label">CSV 内容<textarea value={csv} onChange={(event) => setCsv(event.target.value)} rows={13} spellCheck={false} /></label>
          {error && <div className="form-error">{error}</div>}
          {result && <div className="import-result"><Icon name="check" /><div><strong>导入完成：{result.imported} 行已处理，{result.skipped} 行跳过</strong>{result.errors.map((item) => <p key={item}>{item}</p>)}</div></div>}
          <button className="button primary full" onClick={() => void submit()} disabled={loading}>{loading ? "正在导入…" : "导入客户库"}</button>
        </article>
        <aside className="panel import-guide"><span className="eyebrow">DATA QUALITY</span><h2>名单越准，回复率越高</h2><ol><li><b>必须有公司名称和官网</b><span>系统以域名去重，并只调研该公司公开网页。</span></li><li><b>优先业务邮箱</b><span>sales、export、wholesale、info 比私人邮箱更适合冷启动。</span></li><li><b>先小批量验证</b><span>每个细分市场先做 20–30 家，再按回复结果调整话术。</span></li><li><b>不要导入单体健身房</b><span>除非它是多门店采购或新建商业项目。</span></li></ol></aside>
      </section>
    </>
  );
}

function DiscoveryView({
  onCompleted,
  onSelect,
}: {
  onCompleted: () => Promise<void>;
  onSelect: (id: string) => void;
}) {
  const [config, setConfig] = useState<DiscoveryConfig | null>(null);
  const [runs, setRuns] = useState<DiscoveryRun[]>([]);
  const [mode, setMode] = useState<DiscoveryMode>("free-browser");
  const [engine, setEngine] = useState<FreeSearchEngine>("google");
  const [market, setMarket] = useState("United Kingdom");
  const [segment, setSegment] = useState<DiscoverySegment>("importer-distributor");
  const [productFocus, setProductFocus] = useState<DiscoveryProductFocus>("dumbbells-plates");
  const [freePlan, setFreePlan] = useState<FreeSearchPlan | null>(null);
  const [websites, setWebsites] = useState("");
  const [result, setResult] = useState<DiscoveryRunResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextConfig, nextRuns] = await Promise.all([
        api<DiscoveryConfig>("/api/discovery/config"),
        api<DiscoveryRun[]>("/api/discovery/runs"),
      ]);
      setConfig(nextConfig);
      setRuns(nextRuns);
    } catch (err) {
      setError(err instanceof Error ? err.message : "一键获客配置加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setFreePlan(null); }, [engine, market, segment, productFocus]);

  async function runBraveDiscovery() {
    if (!config?.configured) return;
    setRunning(true);
    setError("");
    try {
      const next = await api<DiscoveryRunResult>("/api/discovery/run", {
        method: "POST",
        body: { market, segment, productFocus, limit: config.dailyLimit },
      });
      setResult(next);
      await onCompleted();
      setRuns(await api<DiscoveryRun[]>("/api/discovery/runs"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "今天的客户搜索没有完成");
    } finally {
      setRunning(false);
    }
  }

  async function prepareFreeSearch() {
    setRunning(true);
    setError("");
    try {
      const nextPlan = await api<FreeSearchPlan>("/api/discovery/free-plan", {
        method: "POST",
        body: { market, segment, productFocus, engine },
      });
      setFreePlan(nextPlan);
      for (const item of nextPlan.queries) await openExternalUrl(item.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "免费搜索页面没有打开");
    } finally {
      setRunning(false);
    }
  }

  async function importFreeWebsites() {
    if (!websites.trim()) {
      setError("请先从搜索结果中复制企业官网，每行粘贴一个网址。");
      return;
    }
    setRunning(true);
    setError("");
    try {
      const next = await api<DiscoveryRunResult>("/api/discovery/manual-import", {
        method: "POST",
        body: { market, segment, productFocus, websites, limit: config?.dailyLimit ?? 8 },
      });
      setResult(next);
      await onCompleted();
      setRuns(await api<DiscoveryRun[]>("/api/discovery/runs"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "官网导入和联系方式提取没有完成");
    } finally {
      setRunning(false);
    }
  }

  async function copyQuery(query: string) {
    try {
      await navigator.clipboard.writeText(query);
    } catch {
      setError("搜索词复制失败，请手动选择文字复制。");
    }
  }

  const contactLeads = result?.leads.filter(
    (lead) => lead.contactEmail || lead.contactPhone || lead.contactWhatsapp,
  ) ?? [];

  return (
    <>
      <header className="page-heading">
        <div><span className="eyebrow">DAILY BUYER DISCOVERY</span><h1>一键找客户</h1><p>默认使用零费用的浏览器搜索；粘贴企业官网后，软件自动提取公开联系方式、去重并评分。</p></div>
        <div className="provider-chip ready"><span className="pulse" />{loading ? "正在准备免费模式" : config?.configured ? "免费模式可用 · Brave 已连接" : "免费模式可用 · 不需要密钥"}</div>
      </header>

      {error && <div className="form-error discovery-error">{error}</div>}
      <section className="discovery-layout">
        <article className="panel discovery-console">
          <div className="panel-heading"><div><span className="eyebrow">TODAY'S SEARCH</span><h2>选择今天要找的客户</h2></div><span>每批最多 {config?.dailyLimit ?? 8} 家新公司</span></div>
          <div className="discovery-mode-switch" role="tablist" aria-label="搜索方式">
            <button className={mode === "free-browser" ? "active" : ""} onClick={() => setMode("free-browser")} disabled={running}><strong>免费浏览器搜索</strong><small>默认 · 不需要 API</small></button>
            <button className={mode === "brave" ? "active" : ""} onClick={() => setMode("brave")} disabled={running}><strong>Brave 自动搜索</strong><small>可选 · 使用 API 额度</small></button>
          </div>
          <div className="discovery-controls">
            <label>目标市场<select value={market} onChange={(event) => setMarket(event.target.value)} disabled={running}>{(config?.markets ?? [market]).map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
            <label>客户类型<select value={segment} onChange={(event) => setSegment(event.target.value as DiscoverySegment)} disabled={running}>{(config?.segments ?? []).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <label>产品方向<select value={productFocus} onChange={(event) => setProductFocus(event.target.value as DiscoveryProductFocus)} disabled={running}>{(config?.productFocuses ?? []).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          </div>

          {mode === "free-browser" ? (
            <div className="free-search-workflow">
              <div className="free-search-head"><span>步骤 1</span><div><strong>打开三组精准搜索</strong><p>软件只打开搜索页面，不抓取搜索引擎，也不会产生 API 费用。</p></div></div>
              <div className="free-engine-row">
                <label>使用搜索引擎<select value={engine} onChange={(event) => setEngine(event.target.value as FreeSearchEngine)} disabled={running}><option value="google">Google</option><option value="bing">Bing</option><option value="duckduckgo">DuckDuckGo</option></select></label>
                <button className="button primary" disabled={running || loading} onClick={() => void prepareFreeSearch()}><Icon name="external" size={18} />{running ? "正在打开…" : "生成并打开 3 组搜索"}</button>
              </div>
              {freePlan && <div className="free-query-list">{freePlan.queries.map((item) => <div key={item.id}><span><b>{item.label}</b><code title={item.query}>{item.query}</code></span><button title="复制搜索词" onClick={() => void copyQuery(item.query)}><Icon name="copy" size={14} /></button><button title="重新打开搜索" onClick={() => void openExternalUrl(item.url).catch((err) => setError(err instanceof Error ? err.message : "无法打开搜索"))}><Icon name="external" size={14} /></button></div>)}</div>}
              <div className="free-search-head second"><span>步骤 2</span><div><strong>粘贴确认过的企业官网</strong><p>每行一个网址；也支持“公司名称 | 官网网址”。不要粘贴 Alibaba、LinkedIn 或搜索结果页。</p></div></div>
              <label className="website-paste">企业官网列表<textarea value={websites} onChange={(event) => setWebsites(event.target.value)} rows={7} spellCheck={false} placeholder={"https://buyer-one.com\nABC Fitness | https://buyer-two.co.uk"} /></label>
              <div className="website-import-footer"><span>已粘贴 {websites.split(/\r?\n/).filter((line) => line.trim()).length} 行</span><button className="button secondary" disabled={running || loading || !websites.trim()} onClick={() => void importFreeWebsites()}><Icon name="search" size={18} />{running ? "正在访问官网并提取…" : "导入官网并提取联系方式"}</button></div>
            </div>
          ) : (
            <>
              <button className="button primary discovery-run-button" disabled={running || loading || !config?.configured} onClick={() => void runBraveDiscovery()}><Icon name="search" size={20} />{running ? "正在搜索官网并提取联系方式…" : "使用 Brave 全自动搜索"}</button>
              {!config?.configured && !loading && <div className="setup-callout"><Icon name="shield" /><div><strong>Brave 是可选自动模式</strong><p>免费浏览器模式无需任何密钥。只有需要全自动搜索时，才到“软件设置”粘贴 Brave Search API 密钥。</p></div></div>}
            </>
          )}
          <div className="discovery-policy"><strong>系统边界</strong>{(config?.policy ?? []).map((item) => <p key={item}><Icon name="check" size={13} />{item}</p>)}</div>
        </article>

        <aside className="panel discovery-result">
          <div className="panel-heading"><div><span className="eyebrow">LATEST RESULT</span><h2>{result ? `${result.run.contactCount} 家有联系方式` : "等待今天的结果"}</h2></div>{result && <span>{result.reused ? "今日结果已去重复用" : `${result.run.importedCount} 家新公司`}</span>}</div>
          {!result ? <EmptyState title={mode === "free-browser" ? "先打开搜索，再粘贴企业官网" : "点击一次，生成今天的客户清单"} text={mode === "free-browser" ? "选择真正的买家公司官网后，软件会自动去重、调研并提取公开邮箱、电话或 WhatsApp。" : "系统会搜索官网、按域名去重、分析产品匹配，并提取公开邮箱、电话或 WhatsApp。"} /> : contactLeads.length ? <div className="contact-result-list">{contactLeads.map((lead) => <button key={lead.id} onClick={() => onSelect(lead.id)}><span className="contact-result-company"><strong>{lead.companyName}</strong><small>{lead.country} · 匹配度 {lead.score}</small></span><span className="contact-result-detail"><b>{lead.contactEmail || lead.contactPhone}</b><small>{lead.contactWhatsapp ? "WhatsApp 可用" : lead.contactPageUrl ? "官网联系页可用" : "公开联系方式"}</small></span><span className="arrow">→</span></button>)}</div> : <EmptyState title="本次没有提取到公开联系方式" text={`已处理 ${result.run.searchedCount} 个官网、导入 ${result.run.importedCount} 家；可查看客户库中的联系页或换一批官网。`} />}
        </aside>
      </section>

      <section className="panel discovery-history">
        <div className="panel-heading"><div><span className="eyebrow">RUN HISTORY</span><h2>最近运行记录</h2></div><button className="text-button" onClick={() => void load()} disabled={loading}><Icon name="refresh" size={14} />刷新</button></div>
        {runs.length ? <div className="run-history-table"><div className="run-history-head"><span>日期 / 市场</span><span>状态</span><span>新增</span><span>有联系方式</span><span>失败</span></div>{runs.map((run) => <div className="run-history-row" key={run.id}><span><strong>{run.runDate} · {run.market}</strong><small>{config?.segments.find((item) => item.value === run.segment)?.label ?? run.segment} · {run.provider === "free-browser" ? "免费浏览器" : "Brave API"}</small></span><span className={`run-status ${run.status}`}>{run.status === "complete" ? "已完成" : run.status === "running" ? "运行中" : "失败"}</span><b>{run.importedCount}</b><b>{run.contactCount}</b><b>{run.failedCount}</b></div>)}</div> : <p className="muted">还没有运行记录。</p>}
      </section>
    </>
  );
}

function PlaybookView() {
  const [country, setCountry] = useState("United Kingdom");
  const [segment, setSegment] = useState("fitness equipment distributor");
  const queries = [
    `"${segment}" "dumbbells" "${country}"`,
    `"commercial gym equipment" "weight plates" distributor "${country}"`,
    `"private label" fitness equipment "${country}"`,
    `"gym project" supplier "free weights" "${country}"`,
  ];
  return (
    <>
      <header className="page-heading"><div><span className="eyebrow">GO-TO-MARKET</span><h1>市场打法</h1><p>围绕 FEITELI 的真实产品结构找买家，而不是广撒网。</p></div></header>
      <section className="icp-grid">
        {[{n:"01",title:"进口商 / 经销商",text:"已有哑铃、杠铃片、杠铃杆和商业力量器材目录，具备仓库或经销网络。",fit:"最高优先级"},{n:"02",title:"自有品牌客户",text:"官网强调 private label、OEM、custom logo，需要稳定的产品系列和包装。",fit:"高毛利机会"},{n:"03",title:"商业项目供应商",text:"为酒店、健身房、学校或地产项目配置自由力量区，适合整区组合报价。",fit:"混柜机会"},{n:"04",title:"多门店健身房",text:"仅筛选总部集中采购、正在扩店或翻新的连锁，跳过单体会员制场馆。",fit:"选择性跟进"}].map((item) => <article className="icp-card" key={item.n}><span>{item.n}</span><h3>{item.title}</h3><p>{item.text}</p><small>{item.fit}</small></article>)}
      </section>
      <section className="playbook-grid">
        <article className="panel query-builder"><div className="panel-heading"><div><span className="eyebrow">DISCOVERY QUERIES</span><h2>目标公司搜索式</h2></div></div><div className="query-controls"><label>目标国家<input value={country} onChange={(event) => setCountry(event.target.value)} /></label><label>客户类型<select value={segment} onChange={(event) => setSegment(event.target.value)}><option value="fitness equipment distributor">健身器材经销商</option><option value="gym equipment importer">健身器材进口商</option><option value="private label fitness brand">自有品牌</option><option value="commercial gym project supplier">商业项目供应商</option></select></label></div><div className="query-list">{queries.map((query) => <div key={query}><code>{query}</code><button onClick={() => void navigator.clipboard.writeText(query)} title="复制"><Icon name="copy" /></button><a href={`https://www.google.com/search?q=${encodeURIComponent(query)}`} target="_blank" rel="noreferrer" title="搜索"><Icon name="external" /></a></div>)}</div><p className="compliance-note"><Icon name="shield" />系统不绕过 Google、LinkedIn 或目录网站限制批量抓取；确认公司后，把官网加入客户库即可自动调研。</p></article>
        <aside className="panel cadence"><span className="eyebrow">OUTREACH CADENCE</span><h2>高回复节奏</h2><div className="cadence-step"><b>D0</b><div><strong>首封：相关性 + 一个问题</strong><p>不带附件，不堆产品，只问是否需要匹配画册和报价。</p></div></div><div className="cadence-step"><b>D4</b><div><strong>跟进 1：降低回复门槛</strong><p>让客户只回复重量区间或预计数量。</p></div></div><div className="cadence-step"><b>D10</b><div><strong>跟进 2：礼貌结束</strong><p>给出 catalogue / later 两个简单选项，之后进入培育。</p></div></div><div className="cadence-step"><b>D30+</b><div><strong>有信号再触达</strong><p>新品、展会、价格窗口或扩店项目，而不是机械重复。</p></div></div></aside>
      </section>
    </>
  );
}

function SettingsView({ notify, onSaved }: { notify: (message: string) => void; onSaved: () => Promise<void> }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [form, setForm] = useState<AppSettingsUpdate>({});
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [fileMessage, setFileMessage] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await api<AppSettings>("/api/settings");
      setSettings(next);
      setForm({
        companyName: next.companyName,
        website: next.website,
        senderName: next.senderName,
        senderTitle: next.senderTitle,
        senderEmail: next.senderEmail,
        senderWhatsapp: next.senderWhatsapp,
        dailyLimit: next.dailyLimit,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "设置加载失败");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function update<K extends keyof AppSettingsUpdate>(key: K, value: AppSettingsUpdate[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy("save"); setError("");
    try {
      const next = await api<AppSettings>("/api/settings", {
        method: "PATCH",
        body: { ...form, ...(apiKey.trim() ? { braveApiKey: apiKey.trim() } : {}) },
      });
      setSettings(next); setApiKey("");
      await onSaved();
      notify("软件设置已保存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "设置保存失败");
    } finally { setBusy(""); }
  }

  async function removeApiKey() {
    if (!window.confirm("确认删除这台电脑中保存的 Brave Search API 密钥？")) return;
    setBusy("key"); setError("");
    try {
      const next = await api<AppSettings>("/api/settings", { method: "PATCH", body: { removeBraveApiKey: true } });
      setSettings(next); setApiKey(""); notify("搜索 API 密钥已删除");
    } catch (err) { setError(err instanceof Error ? err.message : "密钥删除失败"); }
    finally { setBusy(""); }
  }

  async function backup() {
    setBusy("backup"); setError(""); setFileMessage("");
    try {
      const result = await backupDatabase();
      if (result.completed) {
        setFileMessage(`${result.message ?? "备份完成"}${result.path ? `\n${result.path}` : ""}`);
        notify("本地数据备份完成");
      }
    } catch (err) { setError(err instanceof Error ? err.message : "备份失败"); }
    finally { setBusy(""); }
  }

  async function restore() {
    setBusy("restore"); setError(""); setFileMessage("");
    try {
      const result = await restoreDatabase();
      if (result.completed) {
        notify("数据恢复完成，正在刷新");
        window.setTimeout(() => window.location.reload(), 300);
      }
    } catch (err) { setError(err instanceof Error ? err.message : "恢复失败"); }
    finally { setBusy(""); }
  }

  if (!settings) return <section className="page"><div className="page-heading"><div><span className="eyebrow">LOCAL DESKTOP APP</span><h1>软件设置</h1></div></div><div className="panel settings-loading">正在读取本地设置…</div>{error && <div className="form-error">{error}</div>}</section>;

  return (
    <section className="page settings-page">
      <div className="page-heading"><div><span className="eyebrow">LOCAL DESKTOP APP</span><h1>软件设置</h1><p>Windows 与 macOS 使用同一套设置和备份格式。</p></div></div>
      {error && <div className="global-error static">{error}</div>}
      <div className="settings-grid">
        <form className="panel settings-form" onSubmit={save}>
          <div className="section-title"><div><span className="eyebrow">OPTIONAL SEARCH API</span><h2>可选全自动搜索</h2></div><span className={`connection-pill ${settings.braveConfigured ? "ready" : "missing"}`}>{settings.braveConfigured ? "Brave 已配置" : "无需配置"}</span></div>
          <p className="settings-help">默认的免费浏览器搜索不需要密钥。Brave 仅用于可选的全自动模式，与您的网站后台无关。<a href="https://brave.com/search/api/" target="_blank" rel="noreferrer">打开 Brave 页面 <Icon name="external" size={13} /></a></p>
          <label>Brave Search API 密钥（可留空）<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="off" placeholder={settings.braveConfigured ? "已安全保存；留空表示不修改" : "免费模式无需填写"} /></label>
          <div className="settings-inline"><label>每天最多新增客户<input type="number" min={1} max={12} value={Number(form.dailyLimit ?? 8)} onChange={(event) => update("dailyLimit", Number(event.target.value))} /></label>{settings.braveConfigured && <button type="button" className="text-danger" disabled={Boolean(busy)} onClick={() => void removeApiKey()}>删除密钥</button>}</div>

          <div className="settings-divider" />
          <div className="section-title"><div><span className="eyebrow">EMAIL IDENTITY</span><h2>开发信署名</h2></div></div>
          <p className="settings-help">以下信息只写入您审核的邮件草稿；网站地址只是签名文字，不会连接网站后台。</p>
          <div className="settings-fields">
            <label className="span-2">公司名称<input value={String(form.companyName ?? "")} onChange={(event) => update("companyName", event.target.value)} required /></label>
            <label>发件人姓名<input value={String(form.senderName ?? "")} onChange={(event) => update("senderName", event.target.value)} required /></label>
            <label>职位<input value={String(form.senderTitle ?? "")} onChange={(event) => update("senderTitle", event.target.value)} /></label>
            <label>发件邮箱<input type="email" value={String(form.senderEmail ?? "")} onChange={(event) => update("senderEmail", event.target.value)} required /></label>
            <label>WhatsApp<input value={String(form.senderWhatsapp ?? "")} onChange={(event) => update("senderWhatsapp", event.target.value)} /></label>
            <label className="span-2">签名中的网站<input type="url" value={String(form.website ?? "")} onChange={(event) => update("website", event.target.value)} placeholder="可留空" /></label>
          </div>
          <button className="button primary" disabled={Boolean(busy)}><Icon name="check" />{busy === "save" ? "正在保存…" : "保存设置"}</button>
        </form>

        <aside className="settings-side">
          <section className="panel local-data-card">
            <div className="local-data-icon"><Icon name="shield" size={24} /></div>
            <span className="eyebrow">LOCAL DATA</span><h2>数据只在本机</h2>
            <p>客户资料、评分、草稿和跟进记录保存在软件的本地 SQLite 数据库中，不上传到您的网站。</p>
            <ul><li>Windows 与 Mac 备份文件通用</li><li>备份不包含 API 密钥</li><li>换电脑后恢复备份即可使用免费模式</li></ul>
            <div className="backup-actions"><button className="button secondary" disabled={Boolean(busy)} onClick={() => void backup()}><Icon name="download" />{busy === "backup" ? "备份中…" : "备份数据"}</button><button className="button ghost" disabled={Boolean(busy)} onClick={() => void restore()}><Icon name="upload" />{busy === "restore" ? "恢复中…" : "恢复备份"}</button></div>
            {fileMessage && <pre className="file-message">{fileMessage}</pre>}
          </section>
          <section className="panel separation-card"><span className="eyebrow">INDEPENDENT SYSTEM</span><h3>与网站完全分离</h3><p>桌面版没有网站管理权限，不读取网站数据库，也不需要部署到任何网站服务。</p><div className="separation-flow"><span>本地软件</span><b>→</b><span>搜索公开网页</span><b>→</b><span>本地客户库</span></div></section>
        </aside>
      </div>
    </section>
  );
}

function SuppressionsView({ items, onRefresh }: { items: Suppression[]; onRefresh: () => void }) {
  const [kind, setKind] = useState<"email" | "domain">("domain");
  const [key, setKey] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  async function add(event: FormEvent) { event.preventDefault(); setError(""); try { await api("/api/suppressions", { method: "POST", body: { kind, key, reason } }); setKey(""); setReason(""); onRefresh(); } catch (err) { setError(err instanceof Error ? err.message : "保存失败"); } }
  async function remove(id: string) { if (!window.confirm("确认从退订名单移除？这不会自动恢复任何发送任务。")) return; await api(`/api/suppressions/${id}`, { method: "DELETE" }); onRefresh(); }
  return (
    <>
      <header className="page-heading"><div><span className="eyebrow">DO-NOT-CONTACT</span><h1>退订名单</h1><p>任何被拒绝、退订或不适合联系的邮箱与域名，都在发送前自动拦截。</p></div></header>
      <section className="suppression-layout"><form className="panel suppression-form" onSubmit={add}><span className="eyebrow">ADD RECORD</span><h2>新增禁止联系</h2><label>类型<select value={kind} onChange={(event) => setKind(event.target.value as "email" | "domain")}><option value="domain">整个公司域名</option><option value="email">单个邮箱</option></select></label><label>{kind === "domain" ? "域名" : "邮箱"}<input value={key} onChange={(event) => setKey(event.target.value)} placeholder={kind === "domain" ? "company.com" : "buyer@company.com"} required /></label><label>原因<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} placeholder="退订、明确拒绝、不符合定位…" /></label>{error && <div className="form-error">{error}</div>}<button className="button primary full">加入退订名单</button></form><article className="panel suppression-list"><div className="panel-heading"><div><span className="eyebrow">SUPPRESSED</span><h2>{items.length} 条记录</h2></div></div>{items.length ? items.map((item) => <div className="suppression-row" key={item.id}><div className="suppression-kind"><Icon name="shield" /><span>{item.kind === "domain" ? "域名" : "邮箱"}</span></div><div><strong>{item.normalizedKey}</strong><small>{item.reason || "未备注原因"}</small></div><time>{formatDate(item.createdAt)}</time><button className="text-button danger" onClick={() => void remove(item.id)}>移除</button></div>) : <EmptyState title="目前没有退订记录" text="客户拒绝或退订后，应立即加入这里。" />}</article></section>
    </>
  );
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function LeadDrawer({ lead, onClose, onChanged, notify }: { lead: Lead; onClose: () => void; onChanged: () => void; notify: (message: string) => void }) {
  const activeDraft = lead.drafts?.find((draft) => draft.status !== "sent" && draft.status !== "cancelled") ?? lead.drafts?.[0];
  const [subject, setSubject] = useState(activeDraft?.subject ?? "");
  const [body, setBody] = useState(activeDraft?.body ?? "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { setSubject(activeDraft?.subject ?? ""); setBody(activeDraft?.body ?? ""); }, [activeDraft?.id, activeDraft?.subject, activeDraft?.body]);
  async function act(label: string, fn: () => Promise<unknown>) { setBusy(label); setError(""); try { await fn(); await onChanged(); notify(label); } catch (err) { setError(err instanceof Error ? err.message : `${label}失败`); } finally { setBusy(""); } }
  function gmail(draft: Draft) { if (!lead.contactEmail) { setError("请先补充公开业务邮箱。"); return; } const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(lead.contactEmail)}&su=${encodeURIComponent(subject || draft.subject)}&body=${encodeURIComponent(body || draft.body)}`; window.open(url, "_blank", "noopener,noreferrer"); }
  return (
    <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="lead-drawer">
        <div className="drawer-top"><div><span className="eyebrow">ACCOUNT INTELLIGENCE</span><h2>{lead.companyName}</h2><a href={lead.website} target="_blank" rel="noreferrer">{lead.domain} <Icon name="external" size={13} /></a></div><button className="icon-button" onClick={onClose}><Icon name="x" /></button></div>
        <div className="drawer-summary"><div className={`score-ring ${lead.tier}`}><strong>{lead.score}</strong><span>/100</span></div><div><TierBadge tier={lead.tier} score={lead.score} /><p>{TYPE_LABELS[lead.companyType] ?? lead.companyType} · {lead.country || "市场待补充"}</p><div className="mini-tags">{lead.productMatches.map((item) => <span key={item}>{item}</span>)}</div></div></div>
        <div className="drawer-actions"><button className="button secondary" disabled={Boolean(busy)} onClick={() => void act("网站调研完成", () => api(`/api/leads/${lead.id}/research`, { method: "POST" }))}><Icon name="refresh" />{lead.researchStatus === "complete" ? "重新调研官网" : "调研官网并评分"}</button>{!activeDraft && <button className="button primary" disabled={Boolean(busy)} onClick={() => void act("首封草稿已生成", () => api(`/api/leads/${lead.id}/drafts`, { method: "POST", body: { kind: "initial" as DraftKind } }))}><Icon name="spark" />生成首封邮件</button>}</div>
        {lead.researchStatus === "failed" && <div className="form-error">官网调研失败：{lead.researchError}</div>}
        {error && <div className="form-error sticky-error">{error}</div>}
        <section className="drawer-section"><div className="section-title"><h3>匹配依据</h3><span>{lead.signals.length} 个信号</span></div>{lead.signals.length ? <div className="signal-list">{lead.signals.map((signal) => <div className="signal-row" key={signal.code}><span className={signal.points > 0 ? "positive" : "negative"}>{signal.points > 0 ? "+" : ""}{signal.points}</span><div><strong>{signal.label}</strong><p>{signal.evidence}</p></div></div>)}</div> : <p className="muted">点击“调研官网并评分”，系统会读取最多 4 个公开页面。</p>}</section>
        <section className="drawer-section contact-block"><div className="section-title"><h3>公开联系方式</h3><div className="source-links">{lead.contactPageUrl && <a href={lead.contactPageUrl} target="_blank" rel="noreferrer">联系页 <Icon name="external" size={12} /></a>}{lead.linkedinUrl && <a href={lead.linkedinUrl} target="_blank" rel="noreferrer">LinkedIn <Icon name="external" size={12} /></a>}{lead.contactWhatsapp && <a href={lead.contactWhatsapp} target="_blank" rel="noreferrer">WhatsApp <Icon name="external" size={12} /></a>}</div></div><div className="contact-grid"><label>联系人<input defaultValue={lead.contactName} onBlur={(event) => { if (event.target.value !== lead.contactName) void act("联系人已更新", () => api(`/api/leads/${lead.id}`, { method: "PATCH", body: { contactName: event.target.value } })); }} placeholder="可手动补充" /></label><label>职位<input defaultValue={lead.contactRole} onBlur={(event) => { if (event.target.value !== lead.contactRole) void act("职位已更新", () => api(`/api/leads/${lead.id}`, { method: "PATCH", body: { contactRole: event.target.value } })); }} placeholder="Purchasing Manager" /></label><label className="span-2">业务邮箱<input type="email" defaultValue={lead.contactEmail} onBlur={(event) => { if (event.target.value !== lead.contactEmail) void act("邮箱已更新", () => api(`/api/leads/${lead.id}`, { method: "PATCH", body: { contactEmail: event.target.value } })); }} placeholder="sales@company.com" /></label><label>公开电话<input defaultValue={lead.contactPhone} onBlur={(event) => { if (event.target.value !== lead.contactPhone) void act("电话已更新", () => api(`/api/leads/${lead.id}`, { method: "PATCH", body: { contactPhone: event.target.value } })); }} placeholder="+44…" /></label><label>WhatsApp 链接<input defaultValue={lead.contactWhatsapp} onBlur={(event) => { if (event.target.value !== lead.contactWhatsapp) void act("WhatsApp 已更新", () => api(`/api/leads/${lead.id}`, { method: "PATCH", body: { contactWhatsapp: event.target.value } })); }} placeholder="https://wa.me/…" /></label></div>{(lead.publicEmails.length > 1 || lead.publicPhones.length > 1) && <div className="email-options"><small>官网还发现：</small>{lead.publicEmails.slice(1).map((email) => <button key={email} onClick={() => void navigator.clipboard.writeText(email)}>{email}</button>)}{lead.publicPhones.slice(1).map((phone) => <button key={phone} onClick={() => void navigator.clipboard.writeText(phone)}>{phone}</button>)}</div>}</section>
        {activeDraft && <section className="drawer-section draft-editor"><div className="section-title"><div><h3>{activeDraft.kind === "initial" ? "首封邮件" : activeDraft.kind === "followup_1" ? "第一次跟进" : "最后一次跟进"}</h3><span className={`draft-status ${activeDraft.status}`}>{activeDraft.status === "draft" ? "待审核" : activeDraft.status === "approved" ? "已批准" : activeDraft.status === "sent" ? "已发送" : "已取消"}</span></div><small>{activeDraft.sentAt ? `发送于 ${formatDate(activeDraft.sentAt)}` : "英文外发稿"}</small></div><label>主题<input value={subject} onChange={(event) => setSubject(event.target.value)} disabled={activeDraft.status === "sent"} /></label><label>正文<textarea value={body} onChange={(event) => setBody(event.target.value)} rows={14} disabled={activeDraft.status === "sent"} /></label><div className="draft-actions"><button className="button ghost" onClick={() => void navigator.clipboard.writeText(`${subject}\n\n${body}`).then(() => notify("邮件已复制"))}><Icon name="copy" />复制</button>{activeDraft.status === "draft" && <><button className="button secondary" disabled={Boolean(busy)} onClick={() => void act("修改已保存", () => api(`/api/drafts/${activeDraft.id}`, { method: "PATCH", body: { subject, body } }))}>保存修改</button><button className="button primary" disabled={Boolean(busy)} onClick={() => void act("草稿已批准", async () => { await api(`/api/drafts/${activeDraft.id}`, { method: "PATCH", body: { subject, body } }); return api(`/api/drafts/${activeDraft.id}/approve`, { method: "POST" }); })}><Icon name="check" />批准发送</button></>}{activeDraft.status === "approved" && <><button className="button primary" onClick={() => gmail(activeDraft)} disabled={!lead.contactEmail}><Icon name="external" />在 Gmail 打开</button><button className="button secondary" disabled={Boolean(busy)} onClick={() => void act("已标记发送并安排跟进", () => api(`/api/drafts/${activeDraft.id}/mark-sent`, { method: "POST" }))}><Icon name="check" />标记已发送</button></>}</div></section>}
        {(lead.status === "contacted" || lead.status === "replied" || lead.status === "nurture") && <section className="drawer-section reply-box"><div className="section-title"><h3>记录客户回复</h3></div><div className="reply-actions"><button onClick={() => void act("已记录积极意向", () => api(`/api/leads/${lead.id}/reply`, { method: "POST", body: { outcome: "positive" } }))}>有采购兴趣</button><button onClick={() => void act("回复已记录", () => api(`/api/leads/${lead.id}/reply`, { method: "POST", body: { outcome: "neutral" } }))}>一般回复</button><button onClick={() => void act("30天后再跟进", () => api(`/api/leads/${lead.id}/reply`, { method: "POST", body: { outcome: "not_now" } }))}>暂时不采购</button><button className="danger" onClick={() => { if (window.confirm("确认客户明确拒绝，并将整个域名加入退订名单？")) void act("已加入退订名单", () => api(`/api/leads/${lead.id}/reply`, { method: "POST", body: { outcome: "not_interested" } })); }}>明确拒绝</button></div></section>}
        <section className="drawer-section"><div className="section-title"><h3>活动记录</h3></div><div className="timeline">{lead.activities?.length ? lead.activities.map((activity) => <div key={activity.id}><span /><div><strong>{activity.detail || activity.type}</strong><time>{formatDate(activity.createdAt)}</time></div></div>) : <p className="muted">暂无活动</p>}</div></section>
        {lead.status !== "suppressed" && <button className="suppress-button" onClick={() => { if (window.confirm("确认禁止再联系这家公司？")) void act("已加入退订名单", () => api(`/api/leads/${lead.id}/suppress`, { method: "POST", body: { kind: "domain", reason: "Manual suppression" } })); }}><Icon name="shield" />禁止再联系这家公司</button>}
      </aside>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<SessionData | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [view, setView] = useState<View>("dashboard");
  const [dashboardData, setDashboardData] = useState(EMPTY_DASHBOARD);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [suppressions, setSuppressions] = useState<Suppression[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState("");
  const [globalError, setGlobalError] = useState("");

  const notify = useCallback((message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); }, []);
  const refresh = useCallback(async () => {
    setLoading(true); setGlobalError("");
    try {
      const [nextDashboard, nextLeads, nextSuppressions] = await Promise.all([
        api<DashboardData>("/api/dashboard"),
        api<Lead[]>("/api/leads"),
        api<Suppression[]>("/api/suppressions"),
      ]);
      setDashboardData(nextDashboard); setLeads(nextLeads); setSuppressions(nextSuppressions);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "数据加载失败");
    } finally { setLoading(false); }
  }, []);
  const openLead = useCallback(async (id: string) => { setGlobalError(""); try { setSelectedLead(await api<Lead>(`/api/leads/${id}`)); } catch (err) { setGlobalError(err instanceof Error ? err.message : "客户详情加载失败"); } }, []);
  const refreshSelected = useCallback(async () => { if (!selectedLead) return; const detail = await api<Lead>(`/api/leads/${selectedLead.id}`); setSelectedLead(detail); await refresh(); }, [selectedLead, refresh]);

  useEffect(() => {
    if (!getToken()) { setChecking(false); return; }
    api<SessionData>("/api/session").then((data) => { setSession(data); return refresh(); }).catch(() => setSession(null)).finally(() => setChecking(false));
  }, [refresh]);
  useEffect(() => { if (session) void refresh(); }, [session, refresh]);

  if (checking) return <div className="boot-screen"><img src="./feiteli-logo-light.svg" alt="FEITELI" /><span>正在打开本地获客系统…</span></div>;
  if (!session) return <LocalStart onSuccess={setSession} />;

  async function seed() { setSeeding(true); try { const result = await api<{ inserted: number }>("/api/demo/seed", { method: "POST" }); notify(result.inserted ? "演示数据已载入" : "客户库已有数据，未载入演示数据"); await refresh(); } finally { setSeeding(false); } }
  function currentTitle() { return NAV.find((item) => item.id === view)?.label ?? "增长总览"; }
  function changeView(next: View) { setView(next); setSidebarOpen(false); }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="sidebar-brand"><img src="./feiteli-logo-light.svg" alt="FEITELI" /><span>EXPORT GROWTH DESK</span></div>
        <nav>{NAV.map((item) => <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => changeView(item.id)}><Icon name={item.icon} /><span>{item.label}</span>{item.id === "review" && dashboardData.totals.draftReady > 0 && <b>{dashboardData.totals.draftReady}</b>}</button>)}</nav>
        <div className="sidebar-position"><span>销售定位</span><strong>Commercial<br />Free Weights</strong><small>Distributor · OEM · Projects</small></div>
        <div className="sidebar-user"><div className="avatar">LF</div><div><strong>{session.sender.name}</strong><small>{session.sender.title}</small></div><button onClick={() => changeView("settings")} title="软件设置"><Icon name="settings" /></button></div>
      </aside>
      {sidebarOpen && <div className="mobile-scrim" onClick={() => setSidebarOpen(false)} />}
      <main className="main-area">
        <div className="mobile-topbar"><button onClick={() => setSidebarOpen(true)}><Icon name="menu" /></button><span>{currentTitle()}</span><img src="./feiteli-logo-light.svg" alt="FEITELI" /></div>
        {globalError && <div className="global-error">{globalError}<button onClick={() => setGlobalError("")}><Icon name="x" size={14} /></button></div>}
        <div className={`content ${loading ? "is-loading" : ""}`}>
          {view === "dashboard" && <DashboardView data={dashboardData} onSelect={(id) => void openLead(id)} onSeed={() => void seed()} onDiscover={() => changeView("discover")} seeding={seeding} />}
          {view === "discover" && <DiscoveryView onCompleted={refresh} onSelect={(id) => void openLead(id)} />}
          {view === "leads" && <LeadsView leads={leads} onSelect={(id) => void openLead(id)} onAdd={() => setAddOpen(true)} onExport={() => void downloadExport().catch((err) => setGlobalError(err instanceof Error ? err.message : "导出失败"))} />}
          {view === "review" && <ReviewView leads={leads} onSelect={(id) => void openLead(id)} />}
          {view === "import" && <ImportView onImported={() => void refresh()} />}
          {view === "playbook" && <PlaybookView />}
          {view === "suppressions" && <SuppressionsView items={suppressions} onRefresh={() => void refresh()} />}
          {view === "settings" && <SettingsView notify={notify} onSaved={async () => setSession(await api<SessionData>("/api/session"))} />}
        </div>
      </main>
      {view !== "settings" && <button className="floating-add" onClick={() => setAddOpen(true)} title="添加公司"><Icon name="plus" size={22} /></button>}
      {addOpen && <AddLeadModal onClose={() => setAddOpen(false)} onCreated={(lead) => { setAddOpen(false); notify("客户已添加"); void refresh(); void openLead(lead.id); }} />}
      {selectedLead && <LeadDrawer lead={selectedLead} onClose={() => setSelectedLead(null)} onChanged={refreshSelected} notify={notify} />}
      {toast && <div className="toast"><Icon name="check" />{toast}</div>}
    </div>
  );
}
