import { html, raw } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";
import { styles } from "./styles";
import { physicsScript } from "./physics";
import { headMeta } from "./meta";
import { featuresGrid } from "./features";
import { analyticsHead } from "./analytics";
import packageJson from "../../../package.json";
import { claudeIcon, keyIcon, linkIcon, openaiIcon, vscodeIcon } from "./client-icons";

// Each install method is a fixed prefix and suffix around the URL (+ query string), so the
// toggle script can rebuild the middle live as the feature cards flip.
type InstallMethod = {
    id: string;
    label: string;
    prefix: string;
    suffix: string;
    /** Signs in with Crystallize (OAuth) rather than carrying credentials. */
    oauth: boolean;
    /** Inline SVG shown before the label: the client's logo, or a generic glyph. */
    icon?: string;
    /** Where to run or paste the command; shown under it while the method is picked. */
    hint?: ReturnType<typeof html>;
};

const INSTALL_BASE_URL = "https://mcp.crystallize.com/mcp";

// The first method is the default. The OAuth ones carry no credentials: the client signs in with Crystallize
// (see "OAuth" in AGENTS.md). Only clients that sign in with a Client ID Metadata Document are offered: the
// Core API has Dynamic Client Registration off, so DCR-only clients (Cursor, Windsurf) can't sign in.
// The Core API accepts `/mcp?exposeWrite=true` as the same resource, so the feature-card query string
// applies to every method.
const installMethods: InstallMethod[] = [
    {
        id: "claude-code",
        icon: claudeIcon,
        label: "Claude Code",
        prefix: "claude mcp add --transport http crystallize ",
        suffix: "",
        oauth: true,
    },
    {
        id: "codex",
        icon: openaiIcon,
        label: "Codex",
        prefix: "codex mcp add crystallize --url ",
        suffix: "",
        oauth: true,
        hint: html`Then sign in with <code>codex mcp login crystallize</code>.`,
    },
    {
        id: "vscode",
        icon: vscodeIcon,
        label: "VS Code",
        prefix: `code --add-mcp '{"name":"crystallize","type":"http","url":"`,
        suffix: `"}'`,
        oauth: true,
    },
    {
        id: "claude-app",
        icon: claudeIcon,
        label: "Claude app",
        prefix: "",
        suffix: "",
        oauth: true,
        hint: html`In Claude on the web or desktop: Settings → Connectors → Add custom connector, and paste this URL.`,
    },
    {
        id: "chatgpt",
        icon: openaiIcon,
        label: "ChatGPT",
        prefix: "",
        suffix: "",
        oauth: true,
        hint: html`In ChatGPT: turn on developer mode (Settings → Apps → Advanced settings), then create an app with
            this URL.`,
    },
    {
        id: "url",
        icon: linkIcon,
        label: "URL",
        prefix: "",
        suffix: "",
        oauth: true,
        hint: html`Any other MCP client: paste this URL. Sign-in needs a client that supports Client ID Metadata
            Documents; otherwise use access tokens.`,
    },
    {
        id: "tokens",
        icon: keyIcon,
        label: "Access tokens",
        prefix: "npx add-mcp ",
        suffix: ` --header "X-Crystallize-Access-Token-Id: YOUR_TOKEN_ID" --header "X-Crystallize-Access-Token-Secret: YOUR_TOKEN_SECRET"`,
        oauth: false,
    },
];

const oauthMethodIds = installMethods
    .filter((m) => m.oauth)
    .map((m) => m.id)
    .join(" ");

const defaultMethod = installMethods[0]!;
const installCommand = `${defaultMethod.prefix}${INSTALL_BASE_URL}${defaultMethod.suffix}`;

// Every deploy publishes a GitHub Release for its vX.Y.Z tag (see .github/workflows/deploy-mcp.yaml).
const version = `v${packageJson.version}`;

// Wires the install-method switch and the feature-card switches: picking a method
// swaps the command around the URL, and flipping a card appends/removes its query
// parameter. Only non-default card states add a parameter, so the default command
// is the clean read-only URL.
const toggleScript = /* js */ `
    (function () {
        var METHODS = ${JSON.stringify(Object.fromEntries(installMethods.map((m) => [m.id, { prefix: m.prefix, suffix: m.suffix }])))};
        var BASE = ${JSON.stringify(INSTALL_BASE_URL)};
        var method = ${JSON.stringify(defaultMethod.id)};
        var cmd = document.getElementById("cmd");
        var block = cmd.closest(".code-block");
        var toggles = document.querySelectorAll(".feature-card.toggle");
        var methodButtons = document.querySelectorAll(".install-method");
        var methodHints = document.querySelectorAll("[data-show-for]");

        function isActive(card) {
            var on = card.classList.contains("on");
            return card.getAttribute("data-append-when") === "on" ? on : !on;
        }
        function rebuild() {
            var params = [];
            toggles.forEach(function (card) {
                var active = isActive(card);
                card.classList.toggle("param-active", active);
                var sub = card.querySelector(".feature-sub");
                if (sub) {
                    sub.textContent = active
                        ? card.getAttribute("data-caption-active")
                        : card.getAttribute("data-caption-default");
                }
                if (active) params.push(card.getAttribute("data-query"));
            });
            var m = METHODS[method];
            cmd.textContent = m.prefix + BASE + (params.length ? "?" + params.join("&") : "") + m.suffix;
            if (block) {
                block.classList.remove("pulse");
                void block.offsetWidth;
                block.classList.add("pulse");
            }
        }
        function flip(card) {
            var on = !card.classList.contains("on");
            card.classList.toggle("on", on);
            card.setAttribute("aria-checked", String(on));
            rebuild();
        }
        function selectMethod(button) {
            method = button.getAttribute("data-method");
            cmd.closest(".code-block").setAttribute("data-method", method);
            methodButtons.forEach(function (b) {
                b.setAttribute("aria-checked", String(b === button));
                b.tabIndex = b === button ? 0 : -1;
            });
            methodHints.forEach(function (hint) {
                hint.hidden = hint.getAttribute("data-show-for").split(" ").indexOf(method) === -1;
            });
            rebuild();
        }
        methodButtons.forEach(function (button, i) {
            button.addEventListener("click", function () { selectMethod(button); });
            // Radio-group keys: arrows move the selection, wrapping at either end.
            button.addEventListener("keydown", function (e) {
                var step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                var next = methodButtons[(i + step + methodButtons.length) % methodButtons.length];
                next.focus();
                selectMethod(next);
            });
        });
        toggles.forEach(function (card) {
            card.addEventListener("click", function () { flip(card); });
            card.addEventListener("keydown", function (e) {
                if (e.key === " " || e.key === "Enter" || e.key === "Spacebar") {
                    e.preventDefault();
                    flip(card);
                }
            });
        });
    })();
`;

const copyButtonScript = /* js */ `
    document.querySelector(".copy-btn").addEventListener("click", function () {
        var btn = this;
        var code = document.getElementById("cmd").textContent;
        navigator.clipboard
            .writeText(code)
            .then(function () {
                btn.textContent = "Copied!";
                btn.disabled = true;
                if (window.plausible) {
                    var method = document.querySelector(".code-block").getAttribute("data-method");
                    window.plausible("Copy Install Command", { props: { method: method } });
                }
                setTimeout(function () {
                    btn.textContent = "Copy";
                    btn.disabled = false;
                }, 3000);
            })
            .catch(function () {
                btn.textContent = "Error!";
            });
    });
`;

type LandingPageOptions = {
    /** Plausible's site-specific `pa-XXXX.js` URL. Omitted (local dev, previews) means no script is emitted. */
    plausibleScriptUrl?: string;
    /** Plausible Events API endpoint, passed to the script through `plausible.init()`. */
    plausibleEndpoint: string;
};

export function landingPage({ plausibleScriptUrl, plausibleEndpoint }: LandingPageOptions): HtmlEscapedString {
    return html`
        <!doctype html>
        <html lang="en">
            <head>
                ${headMeta} ${analyticsHead({ scriptUrl: plausibleScriptUrl, endpoint: plausibleEndpoint })}
                <style>
                    ${raw(styles)}
                </style>
            </head>
            <body>
                <canvas id="pinball"></canvas>

                <div id="top-logo">
                    <img src="https://crystallize.com/crystallize-logo/crystallize-logo.svg" alt="Crystallize" />
                </div>

                <div id="content">
                    <h1>Commerce data.<br />MCP-ready.</h1>
                    <p class="description">
                        Connect your coding agent to Crystallize. Query catalogs, mutate content, manage pricing — all
                        through natural language.
                    </p>

                    <div class="code-block" data-method="${defaultMethod.id}">
                        <div class="install-methods" role="radiogroup" aria-label="How to install">
                            ${installMethods.map(
                                (m) => html`<button
                                    type="button"
                                    class="install-method"
                                    role="radio"
                                    aria-checked="${m === defaultMethod ? "true" : "false"}"
                                    tabindex="${m === defaultMethod ? "0" : "-1"}"
                                    data-method="${m.id}"
                                >
                                    ${m.icon ? raw(m.icon) : ""}<span>${m.label}</span>
                                </button>`,
                            )}
                        </div>
                        <div class="install-output">
                            <button class="copy-btn">Copy</button>
                            <pre id="cmd">${installCommand}</pre>
                        </div>
                    </div>

                    <p class="hint">
                        Read-only by default. Toggle the cards below to add write, skills, or UI tools — the command
                        above updates as you go. Prefer everything bundled? Install the
                        <a
                            href="https://github.com/crystallizeapi/ai/tree/main/use-crystallize"
                            target="_blank"
                            rel="noopener"
                            >Claude plugin</a
                        >.
                    </p>

                    ${installMethods.map(
                        (m) =>
                            m.hint &&
                            html`<p class="hint" data-show-for="${m.id}" ${m === defaultMethod ? "" : "hidden"}>
                                ${m.hint}
                            </p>`,
                    )}

                    <p class="hint" data-show-for="${oauthMethodIds}">
                        No tokens to paste: your client asks you to sign in with Crystallize and pick the tenants it
                        may use.
                    </p>

                    <p class="hint" data-show-for="tokens" hidden>
                        Get tokens at
                        <a href="https://app.crystallize.com" target="_blank" rel="noopener">app.crystallize.com</a>
                        → Settings → Access Tokens
                    </p>

                    ${featuresGrid}

                    <p class="hint" style="margin-top: 32px;">
                        Open Source on
                        <a href="https://github.com/crystallizeapi/ai" target="_blank" rel="noopener">GitHub</a>
                        · Skills, MCP server & usage guide in the
                        <a href="https://crystallizeapi.github.io/ai" target="_blank" rel="noopener">Documentation</a>
                        ·
                        <a href="https://github.com/crystallizeapi/ai/releases/tag/${version}" target="_blank" rel="noopener"
                            >${version}</a
                        >
                    </p>

                    <p class="sling-hint">Drag anywhere to slingshot products ✨</p>
                </div>

                <script src="https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js"></script>
                <script>
                    ${raw(copyButtonScript)};
                </script>
                <script>
                    ${raw(toggleScript)};
                </script>
                <script>
                    ${raw(physicsScript)};
                </script>
            </body>
        </html>
    ` as HtmlEscapedString;
}
