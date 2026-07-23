const $ = id => document.getElementById(id);
let state = null;
let yearsSignature = "";

function send(type, payload = null) {
  window.chrome.webview.postMessage({type, payload});
}

function payload() {
  return {
    config: {
      xnm: $("xnm").value,
      xqm: $("xqm").value,
      interval_minutes: Number($("interval_minutes").value),
      notify_pushplus: $("notify_pushplus").checked,
      notify_desktop: $("notify_desktop").checked,
      start_minimized: $("start_minimized").checked
    },
    pushplus_token: $("pushplus_token").value
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[ch]));
}

function time(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit"});
}

function toast(message, bad = false) {
  if (!message) return;
  const element = $("toast");
  element.textContent = message;
  element.className = `show${bad ? " bad" : ""}`;
  clearTimeout(element.timer);
  element.timer = setTimeout(() => element.className = "", 3500);
}

function renderYears(years, selected) {
  const signature = JSON.stringify(years);
  if (signature !== yearsSignature) {
    $("xnm").innerHTML = years.map(year => `<option value="${escapeHtml(year.value)}">${escapeHtml(year.label)}</option>`).join("");
    yearsSignature = signature;
  }
  $("xnm").value = selected;
}

function renderScores(scores) {
  $("scoreRows").innerHTML = scores.length
    ? scores.map(item => `<tr><td>${escapeHtml(item.course_name)}</td><td>${escapeHtml(item.score)}</td><td>${escapeHtml(item.grade_point)}</td><td>${escapeHtml(item.credit)}</td></tr>`).join("")
    : '<tr><td colspan="4" class="empty"><b>暂无成绩数据</b><span>请确认学期配置，或稍后再次查询</span></td></tr>';
}

function renderNotifications(items) {
  $("activity").hidden = items.length === 0;
  $("notificationList").innerHTML = items.map(item => `<li><b>${escapeHtml(item.channel)}</b><span class="${item.ok ? "ok" : "failed"}">${item.ok ? "发送成功" : "发送失败"}</span><span>${escapeHtml(item.message)}</span></li>`).join("");
}

function render(next) {
  const first = state === null;
  state = next;
  renderYears(next.academic_years, next.config.xnm);
  if (first) {
    $("xqm").value = next.config.xqm;
    $("interval_minutes").value = next.config.interval_minutes;
    $("notify_pushplus").checked = next.config.notify_pushplus;
    $("notify_desktop").checked = next.config.notify_desktop;
    $("start_minimized").checked = next.config.start_minimized;
    $("pushplus_token").value = next.pushplus_token || "";
  }

  const session = next.session.state;
  const connection = next.connection || {mode:"unknown", label:"正在检测", detecting:false, login_button:"检测后登录"};
  const busy = next.querying || connection.detecting || ["loggingin", "validating"].includes(session);
  const failed = ["expired", "error"].includes(session);
  $("statusBadge").className = `status ${busy ? "busy" : session === "ready" ? "ready" : failed ? "error" : "idle"}`;
  $("statusText").textContent = next.session.message;
  $("resultSummary").textContent = next.session.message;
  $("tableWrap").setAttribute("aria-busy", String(busy));
  $("loginButton").disabled = busy;
  $("loginButton").textContent = connection.login_button;
  $("queryButton").disabled = busy;
  $("schedulerButton").disabled = busy;
  $("redetectButton").disabled = busy;
  $("semesterSummary").textContent = next.config.semester_name;
  $("scoreCount").textContent = next.scores.length;
  $("checkedAt").textContent = time(next.checked_at, "尚未查询");
  $("nextCheck").textContent = time(next.scheduler.next_check, next.scheduler.active ? "计算中" : "未启用");
  $("schedulerButton").textContent = next.scheduler.active ? "暂停定时" : "开始定时";
  $("schedulerButton").className = next.scheduler.active ? "active" : "";
  renderScores(next.scores);
  renderNotifications(next.notifications || []);
  const diagnostics = next.diagnostics || {};
  const recentLogs = (diagnostics.recent_logs || []).map(escapeHtml).join("<br>") || "暂无";
  $("diagnostics").innerHTML = `<div><dt>连接方式</dt><dd>${escapeHtml(connection.label)}</dd></div><div><dt>最近检测</dt><dd>${time(connection.detected_at, "尚未检测")}</dd></div><div><dt>会话</dt><dd>${escapeHtml(session)}</dd></div><div><dt>查询状态</dt><dd>${next.querying ? "进行中" : "空闲"}</dd></div><div><dt>日志文件</dt><dd>${escapeHtml(diagnostics.log_path || "--")}</dd></div><div><dt>最近日志</dt><dd>${recentLogs}</dd></div>`;
  toast(next.toast, next.toast_error);
}

$("settingsForm").addEventListener("submit", event => event.preventDefault());
$("saveButton").addEventListener("click", () => send("saveConfig", payload()));
$("loginButton").addEventListener("click", () => send("login", payload()));
$("queryButton").addEventListener("click", () => send("query", payload()));
$("schedulerButton").addEventListener("click", () => send("toggleScheduler", payload()));
$("pushButton").addEventListener("click", () => send("testPush", payload()));
$("tokenHelp").addEventListener("click", () => send("openTokenHelp"));
$("redetectButton").addEventListener("click", () => send("redetect"));
$("clearLoginButton").addEventListener("click", () => { if (confirm("清除后需要重新扫码登录，是否继续？")) send("clearLogin"); });
window.chrome.webview.addEventListener("message", event => render(event.data));
send("ready");
