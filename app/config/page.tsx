"use client";
import { useEffect, useRef, useState } from "react";
import {
  Save, Eye, EyeOff, CheckCircle, AlertCircle,
  Loader2, Info, Wifi, WifiOff, Brain,
} from "lucide-react";
import { DEFAULT_COPILOT_MODEL, type CopilotModelOption } from "@/lib/copilot-models";

type ServerAuthMode = "pat" | "basic";

type JiraConfig = {
  baseUrl: string; email: string; apiToken: string;
  username: string; password: string;
  defaultProject: string; isCloud: boolean; serverAuthMode: ServerAuthMode;
};
type ConfluenceConfig = {
  baseUrl: string; email: string; apiToken: string;
  username: string; password: string;
  spaceKey: string; parentPageId: string; steeringParentPageId: string;
};
type TeamsConfig = { defaultWebhookUrl: string; notifyChannel: "teams" | "none" };
type AlertsConfig = { pollIntervalMinutes: number };
type AzureAiConfig = { endpoint: string; apiKey: string; deploymentName: string; apiVersion: string };
type OpenAiConfig = { apiKey: string; model: string };

type ConnStatus = "idle" | "testing" | "ok" | "error";
type ConnResult = { status: ConnStatus; message: string };
type CopilotAccount = { login: string; host: string };
type SignInMethod = "browser" | "device" | "enterprise";
type SignInFlow = { flowId: string } & (
  | { kind: "device-code"; userCode: string; verificationUri: string }
  | { kind: "open-url"; url: string }
);

const EMPTY_JIRA: JiraConfig = {
  baseUrl: "", email: "", apiToken: "", username: "", password: "",
  defaultProject: "", isCloud: false, serverAuthMode: "pat",
};
const EMPTY_CONF: ConfluenceConfig = {
  baseUrl: "", email: "", apiToken: "", username: "", password: "",
  spaceKey: "", parentPageId: "", steeringParentPageId: "",
};
const EMPTY_AZURE: AzureAiConfig = {
  endpoint: "", apiKey: "", deploymentName: "gpt-4o", apiVersion: "2025-01-01-preview",
};
const EMPTY_OPENAI: OpenAiConfig = { apiKey: "", model: "gpt-4o" };

const POLL_OPTIONS = [
  { value: 5,   label: "5 minutes" },
  { value: 10,  label: "10 minutes" },
  { value: 15,  label: "15 minutes" },
  { value: 30,  label: "30 minutes" },
  { value: 60,  label: "1 hour" },
  { value: 120, label: "2 hours" },
  { value: 180, label: "3 hours" },
  { value: 360, label: "6 hours" },
];

function accountHostSuffix(host: string): string {
  const name = host.replace(/^https?:\/\//, "");
  return name === "github.com" ? "" : ` (${name})`;
}

// ── Validation helpers ────────────────────────────────────────────────────────
function validateJira(jira: JiraConfig): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!jira.baseUrl.trim()) errors.baseUrl = "Base URL is required.";
  else if (!/^https?:\/\//.test(jira.baseUrl)) errors.baseUrl = "Must start with http:// or https://";
  else if (jira.baseUrl.endsWith("/")) errors.baseUrl = "Remove the trailing slash.";

  if (jira.isCloud && !jira.email.trim()) errors.email = "Email is required for Cloud.";
  if (jira.serverAuthMode === "pat" || jira.isCloud) {
    if (!jira.apiToken.trim()) errors.apiToken = "API / Personal Access Token is required.";
  }
  if (!jira.isCloud && jira.serverAuthMode === "basic") {
    if (!jira.username.trim()) errors.username = "Username is required.";
    if (!jira.password.trim()) errors.password = "Password is required.";
  }
  return errors;
}

function validateConfluence(conf: ConfluenceConfig, isCloud: boolean, serverAuthMode: ServerAuthMode): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!conf.baseUrl.trim()) errors.baseUrl = "Base URL is required.";
  else if (!/^https?:\/\//.test(conf.baseUrl)) errors.baseUrl = "Must start with http:// or https://";
  else if (conf.baseUrl.endsWith("/")) errors.baseUrl = "Remove the trailing slash.";

  if (isCloud && !conf.email.trim()) errors.email = "Email is required for Cloud.";
  if (serverAuthMode === "pat" || isCloud) {
    if (!conf.apiToken.trim()) errors.apiToken = "API / Personal Access Token is required.";
  }
  if (!isCloud && serverAuthMode === "basic") {
    if (!conf.username.trim()) errors.username = "Username is required.";
    if (!conf.password.trim()) errors.password = "Password is required.";
  }
  if (!conf.spaceKey.trim()) errors.spaceKey = "Space Key is required.";
  return errors;
}

export default function ConfigPage() {
  const [jira, setJira] = useState<JiraConfig>(EMPTY_JIRA);
  const [confluence, setConfluence] = useState<ConfluenceConfig>(EMPTY_CONF);
  const [teams, setTeams] = useState<TeamsConfig>({ defaultWebhookUrl: "", notifyChannel: "teams" });
  const [alerts, setAlerts] = useState<AlertsConfig>({ pollIntervalMinutes: 15 });
  const [azureAi, setAzureAi] = useState<AzureAiConfig>(EMPTY_AZURE);
  const [openAi, setOpenAi] = useState<OpenAiConfig>(EMPTY_OPENAI);
  const [steeringAiProvider, setSteeringAiProvider] = useState<"auto" | "copilot">("auto");
  const [copilotModel, setCopilotModel] = useState(DEFAULT_COPILOT_MODEL);

  const [show, setShow] = useState({ jiraPat: false, jiraPwd: false, confPat: false, confPwd: false, webhook: false, azureKey: false, openAiKey: false });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; msg: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitted, setSubmitted] = useState(false); // track if user tried to save (show inline errors)

  const [jiraConn, setJiraConn] = useState<ConnResult>({ status: "idle", message: "" });
  const [confConn, setConfConn] = useState<ConnResult>({ status: "idle", message: "" });
  const [azureConn, setAzureConn] = useState<ConnResult>({ status: "idle", message: "" });
  const [openAiConn, setOpenAiConn] = useState<ConnResult>({ status: "idle", message: "" });
  const [copilotConn, setCopilotConn] = useState<ConnResult>({ status: "idle", message: "" });
  const [copilotAccount, setCopilotAccount] = useState<CopilotAccount | null>(null);
  const [copilotAuthStatus, setCopilotAuthStatus] = useState<ConnResult>({ status: "testing", message: "Checking sign-in…" });
  const [copilotFlow, setCopilotFlow] = useState<SignInFlow | null>(null);
  const [signInMethod, setSignInMethod] = useState<SignInMethod>("browser");
  const [enterpriseHost, setEnterpriseHost] = useState("");
  const [copilotAuthBusy, setCopilotAuthBusy] = useState(false);
  const [copilotModels, setCopilotModels] = useState<CopilotModelOption[]>([]);
  const [copilotModelsStatus, setCopilotModelsStatus] = useState<ConnResult>({ status: "idle", message: "" });
  const [modelsRefresh, setModelsRefresh] = useState(0);
  const flowIdRef = useRef<string | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setJira({ ...EMPTY_JIRA, ...d.config.jira });
          setConfluence({ ...EMPTY_CONF, ...d.config.confluence });
          setTeams({ defaultWebhookUrl: "", notifyChannel: "teams", ...d.config.teams });
          setAlerts(d.config.alerts);
          setAzureAi({ ...EMPTY_AZURE, ...d.config.azureAi });
          setOpenAi({ ...EMPTY_OPENAI, ...d.config.openAi });
          setSteeringAiProvider(d.config.steering?.aiProvider === "copilot" ? "copilot" : "auto");
          setCopilotModel(d.config.steering?.copilotModel || DEFAULT_COPILOT_MODEL);
        }
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!copilotAccount) return;
    const controller = new AbortController();
    async function loadModels() {
      setCopilotModelsStatus({ status: "testing", message: "Loading available models…" });
      try {
        const response = await fetch("/api/config/copilot-models", { signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error || "Could not load Copilot models.");
        if (controller.signal.aborted) return;
        setCopilotModels(data.models);
        setCopilotModelsStatus({ status: "ok", message: "" });
      } catch (error) {
        if (controller.signal.aborted) return;
        setCopilotModels([]);
        setCopilotModelsStatus({ status: "error", message: String(error) });
      }
    }
    void loadModels();
    return () => controller.abort();
  }, [copilotAccount, modelsRefresh]);

  useEffect(() => {
    fetch("/api/config/copilot-auth")
      .then((r) => r.json())
      .then((data) => {
        if (!data.success) throw new Error(data.error || "Could not check Copilot sign-in.");
        setCopilotAccount(data.account);
        setCopilotAuthStatus({ status: "idle", message: data.account ? "" : "Not signed in to Copilot." });
      })
      .catch((error) => setCopilotAuthStatus({ status: "error", message: String(error) }));
  }, []);

  useEffect(() => () => {
    const flowId = flowIdRef.current;
    if (flowId) {
      void fetch("/api/config/copilot-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", flowId }),
        keepalive: true,
      }).then((response) => {
        if (!response.ok) console.error("Could not cancel Copilot sign-in:", response.status);
      }).catch((error) => console.error("Could not cancel Copilot sign-in:", error));
    }
  }, []);

  // Reset connection status when relevant fields change
  useEffect(() => { setJiraConn({ status: "idle", message: "" }); }, [jira.baseUrl, jira.apiToken, jira.username, jira.password]);
  useEffect(() => { setConfConn({ status: "idle", message: "" }); }, [confluence.baseUrl, confluence.apiToken, confluence.username, confluence.password, confluence.spaceKey]);
  useEffect(() => { setAzureConn({ status: "idle", message: "" }); }, [azureAi.endpoint, azureAi.apiKey, azureAi.deploymentName]);
  useEffect(() => { setOpenAiConn({ status: "idle", message: "" }); }, [openAi.apiKey, openAi.model]);

  async function handleSave() {
    setSubmitted(true);
    const jiraErrors = validateJira(jira);
    const confErrors = validateConfluence(confluence, jira.isCloud, jira.serverAuthMode);
    if (Object.keys(jiraErrors).length > 0 || Object.keys(confErrors).length > 0) {
      setToast({ type: "error", msg: "Please fix the errors below before saving." });
      setTimeout(() => setToast(null), 5000);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jira, confluence, teams, alerts, azureAi, openAi, steering: { parentPageId: confluence.steeringParentPageId, aiProvider: steeringAiProvider, copilotModel } }),
      });
      const data = await res.json();
      if (data.success) {
        setToast({ type: "success", msg: "Configuration saved!" });
        setSubmitted(false);
      } else {
        setToast({ type: "error", msg: data.error || "Failed to save" });
      }
    } catch (e) {
      setToast({ type: "error", msg: String(e) });
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 5000);
    }
  }

  /** Persist current state to config so test API routes read up-to-date values */
  async function saveForTest() {
    await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jira, confluence, teams, alerts, azureAi, openAi, steering: { parentPageId: confluence.steeringParentPageId, aiProvider: steeringAiProvider, copilotModel } }),
    });
  }

  async function testJira() {
    setJiraConn({ status: "testing", message: "" });
    // Save first so the API route reads the latest values
    await saveForTest();
    const res = await fetch("/api/jira/test");
    const data = await res.json();
    setJiraConn({
      status: data.success ? "ok" : "error",
      message: data.success
        ? `Connected as ${data.user?.displayName || data.user?.name || "unknown"}`
        : data.error,
    });
  }

  async function testConfluence() {
    setConfConn({ status: "testing", message: "" });
    await saveForTest();
    const res = await fetch("/api/confluence/test");
    const data = await res.json();
    setConfConn({
      status: data.success ? "ok" : "error",
      message: data.success
        ? `Connected to space "${data.space?.name || confluence.spaceKey}"`
        : data.error,
    });
  }

  async function testAzure() {
    setAzureConn({ status: "testing", message: "" });
    await saveForTest();
    const res = await fetch("/api/config/test-azure");
    const data = await res.json();
    setAzureConn({
      status: data.success ? "ok" : "error",
      message: data.success ? `Connected — model: ${data.model}` : data.error,
    });
  }

  async function testOpenAi() {
    setOpenAiConn({ status: "testing", message: "" });
    await saveForTest();
    const res = await fetch("/api/config/test-openai");
    const data = await res.json();
    setOpenAiConn({
      status: data.success ? "ok" : "error",
      message: data.success ? `Connected — model: ${data.model}` : data.error,
    });
  }

  async function testCopilot() {
    setCopilotConn({ status: "testing", message: "" });
    try {
      const res = await fetch("/api/config/test-copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: copilotModel }),
      });
      const data = await res.json();
      setCopilotConn({
        status: data.success ? "ok" : "error",
        message: data.success ? "Connected to Copilot" : data.error || "Copilot connection failed",
      });
    } catch (error) {
      setCopilotConn({ status: "error", message: String(error) });
    }
  }

  async function copilotAuthRequest(body: object) {
    const res = await fetch("/api/config/copilot-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Copilot sign-in failed.");
    return data;
  }

  async function signInCopilot() {
    setCopilotAuthBusy(true);
    setCopilotAuthStatus({ status: "testing", message: "Starting GitHub sign-in…" });
    let flowId: string | null = null;
    try {
      const flow: SignInFlow = await copilotAuthRequest({
        action: "start",
        provider: signInMethod === "enterprise" ? "enterprise" : "github",
        method: signInMethod === "device" ? "device-code" : "web",
        ...(signInMethod === "enterprise" ? { host: enterpriseHost } : {}),
      });
      flowId = flow.flowId;
      flowIdRef.current = flowId;
      setCopilotFlow(flow);
      if (flow.kind === "open-url") window.open(flow.url, "_blank", "noopener,noreferrer");
      setCopilotAuthStatus({ status: "testing", message: "Waiting for GitHub authorization…" });
      const result = await copilotAuthRequest({ action: "wait", flowId });
      if (flowIdRef.current !== flowId) return;
      setCopilotAccount(result.account);
      setCopilotAuthStatus({ status: "ok", message: `Signed in as ${result.account.login}.` });
      setCopilotConn({ status: "idle", message: "" });
    } catch (error) {
      if (flowId === null || flowIdRef.current === flowId) {
        setCopilotAuthStatus({ status: "error", message: String(error) });
      }
    } finally {
      if (flowId === null || flowIdRef.current === flowId) {
        flowIdRef.current = null;
        setCopilotFlow(null);
        setCopilotAuthBusy(false);
      }
    }
  }

  async function cancelCopilotSignIn() {
    const flowId = flowIdRef.current;
    if (!flowId) return;
    flowIdRef.current = null;
    try {
      await copilotAuthRequest({ action: "cancel", flowId });
      setCopilotAuthStatus({ status: "idle", message: "Sign-in cancelled." });
    } catch (error) {
      setCopilotAuthStatus({ status: "error", message: String(error) });
    } finally {
      setCopilotFlow(null);
      setCopilotAuthBusy(false);
    }
  }

  async function disconnectCopilot() {
    setCopilotAuthBusy(true);
    try {
      await copilotAuthRequest({ action: "disconnect" });
      setCopilotAccount(null);
      setCopilotModels([]);
      setCopilotConn({ status: "idle", message: "" });
      setCopilotAuthStatus({ status: "idle", message: "Disconnected from this app." });
    } catch (error) {
      setCopilotAuthStatus({ status: "error", message: String(error) });
    } finally {
      setCopilotAuthBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="animate-spin text-blue-500" size={32} />
      </div>
    );
  }

  const isCloud = jira.isCloud;
  const isBasicAuth = !isCloud && jira.serverAuthMode === "basic";
  const jiraErrors = submitted ? validateJira(jira) : {};
  const confErrors = submitted ? validateConfluence(confluence, isCloud, jira.serverAuthMode) : {};

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Configuration</h1>
      <p className="text-gray-500 mb-8 text-sm">
        Credentials are stored on this machine and used to authenticate with the services you configure.
      </p>

      {toast && (
        <div className={`mb-6 flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium
          ${toast.type === "success" ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
          {toast.type === "success" ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
          {toast.msg}
        </div>
      )}

      {/* ── JIRA ──────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        {/* Header row */}
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-gray-900">Jira</h2>
          <div className="flex items-center gap-2">
            <span className="text-gray-500 text-xs">Instance:</span>
            {(["Cloud", "Server / DC"] as const).map((label, i) => {
              const selected = i === 0 ? isCloud : !isCloud;
              return (
                <button key={label} onClick={() => setJira({ ...jira, isCloud: i === 0 })}
                  className={`px-3 py-1 text-xs font-medium border transition
                    ${i === 0 ? "rounded-l-md" : "rounded-r-md border-l-0"}
                    ${selected ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}`}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <Field label="Base URL" required
            placeholder={isCloud ? "https://yourcompany.atlassian.net" : "https://mydomain.com/jira"}
            value={jira.baseUrl}
            hint={!isCloud ? "No trailing slash. e.g. https://company.com/jira" : undefined}
            error={jiraErrors.baseUrl}
            onChange={(v) => setJira({ ...jira, baseUrl: v })} />

          {isCloud && (
            <Field label="Email" required placeholder="you@company.com"
              value={jira.email} error={jiraErrors.email}
              onChange={(v) => setJira({ ...jira, email: v })} />
          )}

          {!isCloud && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Authentication method <Required /></label>
              <div className="flex gap-3">
                {(["pat", "basic"] as ServerAuthMode[]).map((mode) => (
                  <label key={mode}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border cursor-pointer text-sm transition
                      ${jira.serverAuthMode === mode ? "border-blue-500 bg-blue-50 text-blue-800" : "border-gray-200 hover:border-gray-300 text-gray-700"}`}>
                    <input type="radio" className="accent-blue-600"
                      checked={jira.serverAuthMode === mode}
                      onChange={() => setJira({ ...jira, serverAuthMode: mode })} />
                    {mode === "pat" ? "Personal Access Token (PAT)" : "Username & Password"}
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-400 mt-1">
                {jira.serverAuthMode === "pat"
                  ? "Jira → Profile → Personal Access Tokens → Create token (requires Jira ≥ 8.14)"
                  : "Use your regular Jira login credentials"}
              </p>
            </div>
          )}

          {(isCloud || jira.serverAuthMode === "pat") && (
            <PasswordField required
              label={isCloud ? "API Token" : "Personal Access Token (PAT)"}
              value={jira.apiToken} show={show.jiraPat} error={jiraErrors.apiToken}
              onToggle={() => setShow({ ...show, jiraPat: !show.jiraPat })}
              onChange={(v) => setJira({ ...jira, apiToken: v })} />
          )}

          {isBasicAuth && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Username" required placeholder="your.username"
                value={jira.username} error={jiraErrors.username}
                onChange={(v) => setJira({ ...jira, username: v })} />
              <PasswordField label="Password" required
                value={jira.password} show={show.jiraPwd} error={jiraErrors.password}
                onToggle={() => setShow({ ...show, jiraPwd: !show.jiraPwd })}
                onChange={(v) => setJira({ ...jira, password: v })} />
            </div>
          )}

          <Field label="Default Project Key" placeholder="e.g. NWAP"
            value={jira.defaultProject}
            hint="Used for alert polling — can be changed per rule"
            onChange={(v) => setJira({ ...jira, defaultProject: v })} />
        </div>

        {/* Test Connection */}
        <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between">
          <ConnBadge result={jiraConn} />
          <button onClick={testJira} disabled={jiraConn.status === "testing"}
            className="flex items-center gap-2 text-sm px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition">
            {jiraConn.status === "testing"
              ? <Loader2 size={14} className="animate-spin" />
              : <Wifi size={14} />}
            Test Connection
          </button>
        </div>
      </section>

      {/* ── CONFLUENCE ───────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        <div className="flex items-center gap-2 mb-5">
          <h2 className="text-lg font-semibold text-gray-900">Confluence</h2>
          <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">
            same {isCloud ? "Cloud" : "Server"} instance as Jira
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <Field label="Base URL" required
            placeholder={isCloud ? "https://yourcompany.atlassian.net" : "https://mydomain.com/confluence"}
            value={confluence.baseUrl}
            hint={!isCloud ? "Usually a separate path/subdomain from Jira — check your browser URL on Confluence" : undefined}
            error={confErrors.baseUrl}
            onChange={(v) => setConfluence({ ...confluence, baseUrl: v })} />

          {isCloud && (
            <Field label="Email" required placeholder="you@company.com"
              value={confluence.email} error={confErrors.email}
              onChange={(v) => setConfluence({ ...confluence, email: v })} />
          )}

          {(isCloud || jira.serverAuthMode === "pat") && (
            <PasswordField required
              label={isCloud ? "API Token" : "Personal Access Token (PAT)"}
              hint={isCloud ? "Same token as Jira is fine" : "Can reuse the same PAT as Jira"}
              value={confluence.apiToken} show={show.confPat} error={confErrors.apiToken}
              onToggle={() => setShow({ ...show, confPat: !show.confPat })}
              onChange={(v) => setConfluence({ ...confluence, apiToken: v })} />
          )}

          {isBasicAuth && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Username" required placeholder="your.username"
                value={confluence.username} error={confErrors.username}
                onChange={(v) => setConfluence({ ...confluence, username: v })} />
              <PasswordField label="Password" required
                value={confluence.password} show={show.confPwd} error={confErrors.password}
                onToggle={() => setShow({ ...show, confPwd: !show.confPwd })}
                onChange={(v) => setConfluence({ ...confluence, password: v })} />
            </div>
          )}

          <div className="grid grid-cols-3 gap-4">
            <Field label="Space Key" required placeholder="e.g. EADRAX"
              value={confluence.spaceKey} error={confErrors.spaceKey}
              hint="Found in Confluence → Space Settings → Space Details"
              onChange={(v) => setConfluence({ ...confluence, spaceKey: v })} />
            <Field label="Sprint Review Parent Page ID"
              placeholder="e.g. 8307652676"
              hint='From the Sprint Review parent page URL: /pages/{id}/'
              value={confluence.parentPageId}
              onChange={(v) => setConfluence({ ...confluence, parentPageId: v })} />
            <Field label="Steering Parent Page ID"
              placeholder="e.g. 8307652677"
              hint='From the Steering Agenda parent page URL: /pages/{id}/'
              value={confluence.steeringParentPageId}
              onChange={(v) => setConfluence({ ...confluence, steeringParentPageId: v })} />
          </div>
        </div>

        <div className="mt-3 p-3 bg-amber-50 border border-amber-100 rounded-lg text-xs text-amber-800 flex gap-2">
          <Info size={14} className="flex-shrink-0 mt-0.5" />
          <span>
            <strong>Finding Parent Page IDs:</strong> Open the parent page in Confluence.
            The URL will contain <code className="bg-amber-100 px-1 rounded">/pages/8307652676/</code> — copy that number.
          </span>
        </div>

        {/* Test Connection */}
        <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between">
          <ConnBadge result={confConn} />
          <button onClick={testConfluence} disabled={confConn.status === "testing"}
            className="flex items-center gap-2 text-sm px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition">
            {confConn.status === "testing"
              ? <Loader2 size={14} className="animate-spin" />
              : <Wifi size={14} />}
            Test Connection
          </button>
        </div>
      </section>

      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        <div className="flex items-center gap-2 mb-2">
          <Brain size={18} className="text-blue-500" />
          <h2 className="text-lg font-semibold text-gray-900">Steering Agenda AI provider</h2>
        </div>
        <label htmlFor="steering-ai-provider" className="block text-sm font-medium text-gray-700 mb-2">
          Provider
        </label>
        <select id="steering-ai-provider" value={steeringAiProvider}
          onChange={(event) => setSteeringAiProvider(event.target.value === "copilot" ? "copilot" : "auto")}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm">
          <option value="auto">Automatic (OpenAI, then Azure OpenAI)</option>
          <option value="copilot">GitHub Copilot</option>
        </select>
        <p className="text-xs text-gray-500 mt-3">
          Copilot uses the signed-in GitHub account on the server, not an OpenAI API key.
          Agenda generation sends sprint names, dates and goals, plus issue keys, summaries, statuses, types and short excerpts of ticket descriptions to Copilot.
          Check your organization&apos;s data policy before using it. Save the configuration to apply your choice.
        </p>
        <div className="mt-4 rounded-lg border border-gray-200 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm text-gray-700">
              {copilotAccount ? `GitHub account: ${copilotAccount.login}${accountHostSuffix(copilotAccount.host)}` : "GitHub account"}
              {copilotAuthStatus.message && (
                <p role="status" className={`mt-1 text-xs ${copilotAuthStatus.status === "error" ? "text-red-700" : "text-gray-500"}`}>
                  {copilotAuthStatus.message}
                </p>
              )}
            </div>
            {copilotAccount ? (
              <button onClick={disconnectCopilot} disabled={copilotAuthBusy}
                className="text-sm px-4 py-2 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">
                Disconnect
              </button>
            ) : (
              <button onClick={signInCopilot}
                disabled={copilotAuthBusy || copilotAuthStatus.status === "testing" || (signInMethod === "enterprise" && !enterpriseHost.trim())}
                className="text-sm px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
                Sign in with GitHub
              </button>
            )}
          </div>
          {!copilotAccount && !copilotFlow && (
            <div className="mt-4">
              <label htmlFor="copilot-signin-method" className="block text-sm font-medium text-gray-700 mb-2">
                Sign-in method
              </label>
              <select id="copilot-signin-method" value={signInMethod} disabled={copilotAuthBusy}
                onChange={(event) => setSignInMethod(event.target.value as SignInMethod)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm">
                <option value="browser">GitHub.com in browser (works with Microsoft SSO)</option>
                <option value="device">GitHub.com with a device code</option>
                <option value="enterprise">GitHub Enterprise Cloud (*.ghe.com)</option>
              </select>
              {signInMethod === "enterprise" && (
                <input aria-label="GitHub Enterprise Cloud host" value={enterpriseHost} disabled={copilotAuthBusy}
                  onChange={(event) => setEnterpriseHost(event.target.value)}
                  placeholder="company.ghe.com"
                  className="mt-2 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              )}
              <p className="mt-1 text-xs text-gray-500">
                Browser sign-in opens GitHub in this browser, so your existing Microsoft SSO session is used.
              </p>
            </div>
          )}
          {copilotFlow && (
            <div className="mt-4 text-sm text-gray-700">
              {copilotFlow.kind === "device-code" ? (
                <>
                  <p>Open <a href={copilotFlow.verificationUri} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">GitHub device sign-in</a> and enter:</p>
                  <p className="my-2 font-mono font-bold text-lg select-all">{copilotFlow.userCode}</p>
                </>
              ) : (
                <p className="mb-2">
                  Finish signing in on GitHub (a tab should have opened). If it did not,{" "}
                  <a href={copilotFlow.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">open GitHub sign-in</a>.
                  Choose your organization&apos;s single sign-on if prompted.
                </p>
              )}
              <button onClick={cancelCopilotSignIn} className="text-sm text-gray-600 underline">Cancel sign-in</button>
            </div>
          )}
          {copilotAccount && (
            <div className="mt-4">
              <label htmlFor="copilot-model" className="block text-sm font-medium text-gray-700 mb-2">
                Copilot model
              </label>
              <select id="copilot-model" value={copilotModel}
                disabled={copilotModelsStatus.status !== "ok"}
                onChange={(event) => {
                  setCopilotModel(event.target.value);
                  setCopilotConn({ status: "idle", message: "" });
                }}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:opacity-50">
                {!copilotModels.some((model) => model.id === copilotModel) && (
                  <option value={copilotModel}>{copilotModel} (unavailable)</option>
                )}
                {copilotModels.map((model) => (
                  <option key={model.id} value={model.id} disabled={!model.available}>
                    {model.name}{model.available ? "" : " (unavailable)"}
                  </option>
                ))}
              </select>
              {copilotModelsStatus.message && <p role="status" className="mt-1 text-xs text-red-700">{copilotModelsStatus.message}</p>}
              {copilotModelsStatus.status === "ok" && !copilotModels.some((model) => model.id === copilotModel && model.available) && (
                <p role="alert" className="mt-1 text-xs text-red-700">The selected model is unavailable for this account. Choose another model.</p>
              )}
              {copilotModels.find((model) => model.id === copilotModel)?.notices?.map((notice, index) => (
                <p key={index} className="mt-1 text-xs text-amber-700">{notice}</p>
              ))}
              {copilotModelsStatus.status === "error" && (
                <button onClick={() => setModelsRefresh((value) => value + 1)} className="mt-1 text-xs text-blue-600 underline">Retry loading models</button>
              )}
            </div>
          )}
          <p className="mt-3 text-xs text-gray-500">
            Disconnect stops this app using Copilot credentials; it does not remove shared credentials from your system keychain.
          </p>
        </div>
        <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-between">
          <ConnBadge result={copilotConn} />
          <button onClick={testCopilot} disabled={copilotConn.status === "testing" || !copilotAccount ||
            copilotModelsStatus.status !== "ok" || !copilotModels.some((model) => model.id === copilotModel && model.available)}
            className="flex items-center gap-2 text-sm px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition">
            {copilotConn.status === "testing" ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />}
            Test Copilot
          </button>
        </div>
      </section>

      {/* ── AZURE AI ─────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Brain size={18} className="text-purple-500" />
          <h2 className="text-lg font-semibold text-gray-900">Azure OpenAI</h2>
          <span className="text-xs bg-purple-50 text-purple-600 px-2 py-0.5 rounded-full">Steering Agenda</span>
        </div>
        <p className="text-xs text-gray-500 mb-5">
          Optional when using Copilot or OpenAI for the Steering Meeting Agenda.
        </p>

        <div className="grid grid-cols-1 gap-4">
          <Field label="Endpoint"
            placeholder="https://myresource.openai.azure.com"
            hint="Azure Portal → Azure OpenAI resource → Keys and Endpoint"
            value={azureAi.endpoint}
            onChange={(v) => setAzureAi({ ...azureAi, endpoint: v })} />

          <PasswordField label="API Key"
            hint="Azure Portal → Azure OpenAI resource → Keys and Endpoint → KEY 1"
            value={azureAi.apiKey}
            show={show.azureKey}
            onToggle={() => setShow({ ...show, azureKey: !show.azureKey })}
            onChange={(v) => setAzureAi({ ...azureAi, apiKey: v })} />

          <div className="grid grid-cols-2 gap-4">
            <Field label="Deployment Name"
              placeholder="gpt-4o"
              hint="Azure AI Foundry → Deployments → your model name"
              value={azureAi.deploymentName}
              onChange={(v) => setAzureAi({ ...azureAi, deploymentName: v })} />
            <Field label="API Version"
              placeholder="2025-01-01-preview"
              hint="e.g. 2025-01-01-preview"
              value={azureAi.apiVersion}
              onChange={(v) => setAzureAi({ ...azureAi, apiVersion: v })} />
          </div>
        </div>

        <div className="mt-4 p-3 bg-purple-50 border border-purple-100 rounded-lg text-xs text-purple-800 flex gap-2">
          <Info size={14} className="flex-shrink-0 mt-0.5" />
          <span>
            <strong>Getting credentials:</strong> Go to{" "}
            <strong>Azure Portal → Azure OpenAI</strong> → select your resource →{" "}
            <strong>Keys and Endpoint</strong>. Copy the endpoint URL and either KEY 1 or KEY 2.
            The deployment name is found in <strong>Azure AI Foundry → Deployments</strong>.
          </span>
        </div>

        <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between">
          <ConnBadge result={azureConn} />
          <button onClick={testAzure} disabled={azureConn.status === "testing"}
            className="flex items-center gap-2 text-sm px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition">
            {azureConn.status === "testing"
              ? <Loader2 size={14} className="animate-spin" />
              : <Wifi size={14} />}
            Test Connection
          </button>
        </div>
      </section>

      {/* ── OPENAI (CHATGPT) ─────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Brain size={18} className="text-green-500" />
          <h2 className="text-lg font-semibold text-gray-900">OpenAI (ChatGPT)</h2>
          <span className="text-xs bg-green-50 text-green-600 px-2 py-0.5 rounded-full">Steering Agenda</span>
        </div>
        <p className="text-xs text-gray-500 mb-5">
          In automatic mode, OpenAI takes priority over Azure OpenAI. Copilot is selected separately above.
        </p>

        <div className="grid grid-cols-1 gap-4">
          <PasswordField label="API Key"
            hint="platform.openai.com → API keys → Create new secret key"
            value={openAi.apiKey}
            show={show.openAiKey}
            onToggle={() => setShow({ ...show, openAiKey: !show.openAiKey })}
            onChange={(v) => setOpenAi({ ...openAi, apiKey: v })} />

          <Field label="Model"
            placeholder="gpt-4o"
            hint="e.g. gpt-4o, gpt-4o-mini, gpt-4-turbo"
            value={openAi.model}
            onChange={(v) => setOpenAi({ ...openAi, model: v })} />
        </div>

        <div className="mt-4 p-3 bg-green-50 border border-green-100 rounded-lg text-xs text-green-800 flex gap-2">
          <Info size={14} className="flex-shrink-0 mt-0.5" />
          <span>
            <strong>Getting your API key:</strong> Go to{" "}
            <strong>platform.openai.com → API keys</strong> and create a new secret key.
            Make sure your account has billing set up and sufficient credits.
          </span>
        </div>

        <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between">
          <ConnBadge result={openAiConn} />
          <button onClick={testOpenAi} disabled={openAiConn.status === "testing"}
            className="flex items-center gap-2 text-sm px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition">
            {openAiConn.status === "testing"
              ? <Loader2 size={14} className="animate-spin" />
              : <Wifi size={14} />}
            Test Connection
          </button>
        </div>
      </section>

      {/* ── MS TEAMS ─────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">MS Teams Notifications</h2>
        <p className="text-xs text-gray-500 mb-4">Optional — leave blank if you don&apos;t have access yet.</p>

        <PasswordField
          label="Webhook URL"
          hint="Power Automate Workflow URL or legacy Incoming Webhook URL"
          value={teams.defaultWebhookUrl}
          show={show.webhook}
          onToggle={() => setShow({ ...show, webhook: !show.webhook })}
          onChange={(v) => setTeams({ ...teams, defaultWebhookUrl: v })} />

        <div className="mt-4 space-y-3">
          <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl text-xs text-blue-800">
            <p className="font-semibold mb-2">Option A — Power Automate Workflow (Recommended)</p>
            <ol className="list-decimal list-inside space-y-1 text-blue-700">
              <li>Teams → channel → click <strong>···</strong> → <strong>Workflows</strong></li>
              <li>Search <strong>&quot;Post to a channel when a webhook request is received&quot;</strong></li>
              <li>Click → Next → Create → copy the <strong>HTTP POST URL</strong></li>
            </ol>
            <p className="mt-2 italic text-blue-600">No &quot;Workflows&quot;? Ask your Teams admin to enable Power Automate.</p>
          </div>
          <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-500">
            <strong>Option B — Legacy Incoming Webhook:</strong> Channel → ··· → Connectors → &quot;Incoming Webhook&quot; → Configure → Copy URL. (Deprecated by Microsoft in 2024.)
          </div>
        </div>
      </section>

      {/* ── POLLING INTERVAL ─────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Alert Polling Interval</h2>
        <div className="flex items-center gap-4">
          <label className="text-sm font-medium text-gray-700 whitespace-nowrap">Check for new issues every</label>
          <select
            value={alerts.pollIntervalMinutes}
            onChange={(e) => setAlerts({ ...alerts, pollIntervalMinutes: Number(e.target.value) })}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
            {POLL_OPTIONS.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <p className="text-xs text-gray-400 mt-2">
          You can also trigger a manual poll anytime using &quot;Poll Now&quot; on the Alerts page.
        </p>
      </section>

      {/* ── SAVE ─────────────────────────────────────── */}
      <div className="flex justify-end">
        <button onClick={handleSave} disabled={saving}
          className="flex items-center gap-2 bg-blue-600 text-white px-6 py-2.5 rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 transition">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Save Configuration
        </button>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Required() {
  return <span className="text-red-500 ml-0.5">*</span>;
}

function ConnBadge({ result }: { result: ConnResult }) {
  if (result.status === "idle") return <span className="text-xs text-gray-400">Not tested yet</span>;
  if (result.status === "testing") return <span className="text-xs text-gray-400 flex items-center gap-1"><Loader2 size={12} className="animate-spin" />Testing…</span>;
  if (result.status === "ok") return (
    <span className="text-xs text-green-700 flex items-center gap-1.5 bg-green-50 border border-green-200 px-3 py-1 rounded-full">
      <CheckCircle size={13} />{result.message}
    </span>
  );
  return (
    <span className="text-xs text-red-700 flex items-center gap-1.5 bg-red-50 border border-red-200 px-3 py-1 rounded-full max-w-xs truncate">
      <WifiOff size={13} className="flex-shrink-0" />{result.message}
    </span>
  );
}

function Field({ label, placeholder, value, hint, error, required, onChange }: {
  label: string; placeholder?: string; value: string;
  hint?: string; error?: string; required?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <Required />}
      </label>
      <input type="text" placeholder={placeholder} value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 transition
          ${error ? "border-red-400 focus:ring-red-400 bg-red-50" : "border-gray-300 focus:ring-blue-500"}`} />
      {error
        ? <p className="mt-1 text-xs text-red-600 flex items-center gap-1"><AlertCircle size={11} />{error}</p>
        : hint && <p className="mt-1 text-xs text-gray-400">{hint}</p>}
    </div>
  );
}

function PasswordField({ label, hint, value, show, error, required, onToggle, onChange }: {
  label: string; hint?: string; value: string;
  show: boolean; error?: string; required?: boolean;
  onToggle: () => void; onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <Required />}
      </label>
      <div className="relative">
        <input type={show ? "text" : "password"} value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`w-full border rounded-lg px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 transition
            ${error ? "border-red-400 focus:ring-red-400 bg-red-50" : "border-gray-300 focus:ring-blue-500"}`} />
        <button type="button" onClick={onToggle}
          className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600">
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {error
        ? <p className="mt-1 text-xs text-red-600 flex items-center gap-1"><AlertCircle size={11} />{error}</p>
        : hint && <p className="mt-1 text-xs text-gray-400">{hint}</p>}
    </div>
  );
}
