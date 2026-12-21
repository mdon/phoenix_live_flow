/*
 * phoenix_live_flow — node-graph canvas hook for Phoenix LiveView.
 *
 * The server owns the graph (nodes, edges, statuses) and renders it as JSON in
 * data attributes; this hook owns pixels: the viewport (pan / zoom), dragging,
 * wiring, selection, the minimap. Every change of the graph is sent to the
 * server as an event and comes back as new data; nothing is kept here that the
 * server does not know, except the viewport and the selection.
 *
 * Events pushed (to the element's phx-target, else the LiveView):
 *   flow:move       {moves: [{id, x, y}]}
 *   flow:connect    {from, from_port, to, to_port}
 *   flow:delete     {nodes: [id], edges: [id]}
 *   flow:select     {nodes: [id], edges: [id]}
 *   flow:open       {id}                       (double-click)
 *   flow:add        {type, x, y}               (palette drop)
 *   flow:paste      {nodes: [...], edges: [...], x, y}
 *   flow:wire_dropped {from, from_port, x, y}  (a connection let go on empty canvas)
 *   flow:undo / flow:redo                      (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Y)
 *   flow:viewport   {x, y, zoom}               (only with data-track-viewport="true")
 *
 * Styles: injected once as <style id="plf-style">. Under a nonce CSP the
 * nonce comes from data-style-nonce on the canvas, else from
 * <meta name="csp-nonce">; inside PhoenixKit, PhoenixKitInternals.adoptStyle
 * stamps it.
 *
 * Exposes window.PhoenixLiveFlowHooks = {PhoenixLiveFlow: {...}}.
 */
(function () {
  "use strict";

  var NODE_W = 220;
  var HEADER_H = 34;
  var PORT_GAP = 22;
  var GRID = 10;
  var MIN_ZOOM = 0.2;
  var MAX_ZOOM = 4;
  // How a node is drawn by zoom (level of detail): below ICON_ZOOM only its
  // icon, below COMPACT_ZOOM its icon and name, large; from DETAIL_ZOOM up
  // its `detail` text where it has one.
  var ICON_ZOOM = 0.35;
  var COMPACT_ZOOM = 0.6;
  var DETAIL_ZOOM = 1.6;
  // Below this a node's title can't be read: opening a graph never zooms out
  // further; it starts at the first nodes instead (the button fits it all).
  var READABLE_ZOOM = 0.65;

  var STYLE = [
    // The default size sits in the base layer: a page's own height class
    // (Tailwind's utilities layer) must win over it, and unlayered rules
    // beat every layer whatever their specificity.
    "@layer base{.plf{height:100%;min-height:420px}}",
    ".plf{position:relative;overflow:hidden;width:100%;",
    "background-color:var(--color-base-200,#f3f4f6);",
    "background-image:radial-gradient(circle,color-mix(in oklab,var(--color-base-content,#111) 18%,transparent) 1px,transparent 1px);",
    "user-select:none;-webkit-user-select:none;touch-action:none;outline:none;font-size:13px}",
    ".plf:focus-visible{box-shadow:inset 0 0 0 2px var(--color-primary,#6366f1)}",
    ".plf-layer{position:absolute;left:0;top:0;transform-origin:0 0}",
    ".plf-edges{position:absolute;left:0;top:0;overflow:visible;pointer-events:none}",
    ".plf-edge{fill:none;stroke:color-mix(in oklab,var(--color-base-content,#111) 45%,transparent);stroke-width:2;pointer-events:stroke;cursor:pointer}",
    ".plf-edge-hit{fill:none;stroke:transparent;stroke-width:14;pointer-events:stroke;cursor:pointer}",
    ".plf-edge.sel{stroke:var(--color-primary,#6366f1);stroke-width:3}",
    ".plf-edge.live{stroke:var(--color-success,#16a34a)}",
    ".plf-edge.dead{stroke-dasharray:4 6;opacity:.45}",
    ".plf-edge.flow{stroke:var(--color-info,#0ea5e9);stroke-dasharray:8 6;animation:plf-dash .6s linear infinite}",
    "@keyframes plf-dash{to{stroke-dashoffset:-14}}",
    ".plf-temp{fill:none;stroke:var(--color-primary,#6366f1);stroke-width:2;stroke-dasharray:6 4}",
    ".plf-node{position:absolute;width:" + NODE_W + "px;border-radius:10px;background:var(--color-base-100,#fff);",
    "border:1.5px solid color-mix(in oklab,var(--color-base-content,#111) 18%,transparent);",
    "box-shadow:0 1px 3px rgba(0,0,0,.08);cursor:grab}",
    ".plf-node:hover{border-color:color-mix(in oklab,var(--color-primary,#6366f1) 55%,transparent)}",
    ".plf-node.sel{border-color:var(--color-primary,#6366f1);box-shadow:0 0 0 3px color-mix(in oklab,var(--color-primary,#6366f1) 30%,transparent)}",
    ".plf-node.dragging{cursor:grabbing;opacity:.92}",
    ".plf-node.disabled{opacity:.5}",
    ".plf-head{display:flex;align-items:center;gap:8px;height:" + HEADER_H + "px;padding:0 10px;border-bottom:1px solid color-mix(in oklab,var(--color-base-content,#111) 10%,transparent);",
    "border-radius:10px 10px 0 0;background:color-mix(in oklab,var(--plf-accent,var(--color-base-content,#111)) 7%,transparent)}",
    ".plf-icon{width:18px;height:18px;flex:none;color:var(--plf-accent,currentColor)}",
    // zoomed out: name and icon large, the rest hidden; further out, the icon alone
    ".plf-lod-compact .plf-sub,.plf-lod-icon .plf-sub,.plf-lod-compact .plf-plabel,.plf-lod-icon .plf-plabel,.plf-lod-icon .plf-badge{display:none}",
    ".plf-lod-compact .plf-head,.plf-lod-icon .plf-head{height:100%;border-bottom:0;border-radius:10px;gap:12px;padding:0 14px}",
    ".plf-lod-compact .plf-icon{width:40px;height:40px}",
    ".plf-lod-compact .plf-title{font-size:22px;line-height:1.15;white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3}",
    ".plf-lod-icon .plf-head{justify-content:center;background:color-mix(in oklab,var(--plf-accent,var(--color-base-content,#111)) 16%,var(--color-base-100,#fff))}",
    ".plf-lod-icon .plf-title,.plf-lod-icon .plf-dot{display:none}",
    ".plf-lod-icon .plf-icon{width:64px;height:64px}",
    // zoomed in: a node's `detail` text, where it has one, in place of its line
    ".plf-detail{display:none}",
    "[data-plf-pending]>*{opacity:.35;transition:opacity .08s}",
    // hanging under the box, so the box (and its ports) keeps its size
    ".plf-lod-detail .plf-detail{display:block;position:absolute;left:-1px;right:-1px;top:calc(100% - 6px);z-index:1;",
    "padding:10px 12px 8px;font-size:8px;line-height:1.4;white-space:pre-line;overflow:hidden;max-height:150px;pointer-events:none;",
    "color:color-mix(in oklab,var(--color-base-content,#111) 70%,transparent);background:var(--color-base-100,#fff);",
    "border:1px solid color-mix(in oklab,var(--color-base-content,#111) 15%,transparent);border-top:0;border-radius:0 0 10px 10px}",
    ".plf-title{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}",
    ".plf-sub{padding:6px 12px 8px;color:color-mix(in oklab,var(--color-base-content,#111) 60%,transparent);font-size:12px;line-height:1.35;",
    "word-break:break-word;overflow:hidden}",
    ".plf-node.labelled .plf-sub{padding-right:62px}",
    ".plf-text{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden}",
    ".plf-kind{font-size:10px;text-transform:uppercase;letter-spacing:.04em;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".plf-port{position:absolute;width:14px;height:14px;border-radius:50%;background:var(--color-base-100,#fff);",
    "border:2px solid color-mix(in oklab,var(--color-base-content,#111) 45%,transparent);cursor:crosshair;z-index:2}",
    ".plf-port:hover,.plf-port.hot{border-color:var(--color-primary,#6366f1);background:var(--color-primary,#6366f1)}",
    ".plf-port.in{left:-8px}.plf-port.out{right:-8px}",
    ".plf-port.err{border-color:var(--color-error,#dc2626)}",
    ".plf-plabel{position:absolute;right:12px;box-sizing:border-box;max-width:44px;font-size:10px;line-height:1.2;text-align:right;opacity:.7;transform:translateY(-50%);pointer-events:none;",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:1px 4px;border-radius:4px;background:var(--color-base-100,#fff)}",
    ".plf-plabel.err{color:var(--color-error,#dc2626)}",
    ".plf-badge{font-size:10px;padding:1px 6px;border-radius:999px;background:color-mix(in oklab,var(--color-base-content,#111) 10%,transparent);white-space:nowrap}",
    ".plf-node.st-running{border-color:var(--color-info,#0ea5e9);animation:plf-pulse 1.2s ease-in-out infinite}",
    ".plf-node.st-ready{border-color:var(--color-warning,#d97706)}",
    ".plf-node.st-waiting{border-color:var(--color-secondary,#a855f7);border-style:dashed}",
    ".plf-node.st-succeeded{border-color:var(--color-success,#16a34a)}",
    ".plf-node.st-failed{border-color:var(--color-error,#dc2626);background:color-mix(in oklab,var(--color-error,#dc2626) 6%,var(--color-base-100,#fff))}",
    ".plf-node.st-skipped,.plf-node.st-cancelled{opacity:.45}",
    "@keyframes plf-pulse{50%{box-shadow:0 0 0 6px color-mix(in oklab,var(--color-info,#0ea5e9) 25%,transparent)}}",
    ".plf-dot{width:8px;height:8px;border-radius:50%;flex:none}",
    ".plf-dot.st-running{background:var(--color-info,#0ea5e9)}.plf-dot.st-ready{background:var(--color-warning,#d97706)}",
    ".plf-dot.st-waiting{background:var(--color-secondary,#a855f7)}.plf-dot.st-succeeded{background:var(--color-success,#16a34a)}",
    ".plf-dot.st-failed{background:var(--color-error,#dc2626)}.plf-dot.st-skipped,.plf-dot.st-cancelled{background:#9ca3af}",
    ".plf-box{position:absolute;border:1px dashed var(--color-primary,#6366f1);background:color-mix(in oklab,var(--color-primary,#6366f1) 10%,transparent);pointer-events:none}",
    ".plf-tools{position:absolute;right:12px;bottom:12px;display:flex;flex-direction:column;gap:4px;z-index:5}",
    ".plf-tools button{width:30px;height:30px;border-radius:8px;border:1px solid color-mix(in oklab,var(--color-base-content,#111) 15%,transparent);",
    "background:var(--color-base-100,#fff);color:var(--color-base-content,#111);font-size:15px;line-height:1;cursor:pointer}",
    ".plf-tools button:hover{border-color:var(--color-primary,#6366f1)}",
    ".plf-mini{position:absolute;left:12px;bottom:12px;width:180px;height:120px;border-radius:8px;z-index:5;",
    "background:color-mix(in oklab,var(--color-base-100,#fff) 85%,transparent);border:1px solid color-mix(in oklab,var(--color-base-content,#111) 15%,transparent);cursor:pointer}",
    ".plf-mini rect.n{fill:color-mix(in oklab,var(--color-base-content,#111) 35%,transparent)}",
    ".plf-mini rect.v{fill:color-mix(in oklab,var(--color-primary,#6366f1) 12%,transparent);stroke:var(--color-primary,#6366f1);stroke-width:1}",
    ".plf-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:.55;font-size:14px;text-align:center;padding:24px}",
    ".plf-x{position:absolute;width:18px;height:18px;border-radius:50%;background:var(--color-error,#dc2626);color:#fff;font-size:12px;line-height:18px;text-align:center;cursor:pointer;z-index:3;transform:translate(-50%,-50%)}"
  ].join("");

  var styleAdded = false;
  function addStyle(host) {
    if (styleAdded || document.getElementById("plf-style")) { styleAdded = true; return; }
    var el = document.createElement("style");
    el.id = "plf-style";
    el.textContent = STYLE;
    var meta = document.querySelector('meta[name="csp-nonce"]');
    var nonce = (host && host.dataset && host.dataset.styleNonce) || (meta && meta.getAttribute("content"));
    if (nonce) el.setAttribute("nonce", nonce);
    if (window.PhoenixKitInternals && window.PhoenixKitInternals.adoptStyle) {
      window.PhoenixKitInternals.adoptStyle(el);
    }
    document.head.appendChild(el);
    styleAdded = true;
  }

  function parse(json, fallback) {
    if (!json) return fallback;
    try { return JSON.parse(json); } catch (_e) { return fallback; }
  }

  function el(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function svg(tag, attrs, parent) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function selKey(nodes) { return Object.keys(nodes).sort().join(","); }

  function snap(v) { return Math.round(v / GRID) * GRID; }

  function curve(x1, y1, x2, y2) {
    var dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
    return "M" + x1 + "," + y1 + " C" + (x1 + dx) + "," + y1 + " " + (x2 - dx) + "," + y2 + " " + x2 + "," + y2;
  }

  var Hook = {
    mounted: function () {
      addStyle(this.el);
      this.view = { x: 40, y: 40, zoom: 1 };
      this.sel = { nodes: {}, edges: {} };
      this.drag = null;
      this.clip = null;
      this.fitted = false;

      var root = this.el;
      root.classList.add("plf");
      if (!root.hasAttribute("tabindex")) root.setAttribute("tabindex", "0");

      this.layer = el("div", "plf-layer", root);
      this.edgeSvg = svg("svg", { class: "plf-edges", width: "1", height: "1" }, this.layer);
      this.nodeLayer = el("div", null, this.layer);
      this.xButton = null;
      this.empty = el("div", "plf-empty", root);
      this.buildTools();
      this.buildMinimap();

      this.bind();
      this.read();
      var saved = parse(root.dataset.viewport, null);
      if (saved && isFinite(saved.zoom) && isFinite(saved.x) && isFinite(saved.y) && saved.zoom >= READABLE_ZOOM) {
        this.view = { x: saved.x, y: saved.y, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, saved.zoom)) };
        this.fitted = true;
      }
      this.render();
      if (!this.fitted) { this.fit(true); this.fitted = true; }

      var self = this;
      this.handleEvent("flow:fit", function () { self.fit(); });
      this.handleEvent("flow:focus", function (p) { self.focusNode(p.id); });
    },

    updated: function () {
      this.read();
      this.render();
    },

    destroyed: function () {
      document.removeEventListener("dragstart", this._dragstart);
      window.removeEventListener("pointermove", this._move);
      window.removeEventListener("pointerup", this._up);
      window.removeEventListener("pointercancel", this._cancel);
      window.removeEventListener("keyup", this._keyup);
      window.removeEventListener("blur", this._cancel);
      if (this._ro) this._ro.disconnect();
      clearTimeout(this.pendingTimer);
      clearTimeout(this._vt);
    },

    // ── data ───────────────────────────────────────────────────────────
    read: function () {
      var d = this.el.dataset;
      this.graph = parse(d.graph, { nodes: [], edges: [] });
      this.status = parse(d.status, {});
      this.edgeStatus = parse(d.edgeStatus, {});
      this.badges = parse(d.badges, {});
      this.readonly = d.readonly === "true";
      this.emptyText = d.empty || "";
      var selected = parse(d.selected, null);
      if (selected) {
        this.sel = { nodes: {}, edges: {} };
        (selected.nodes || []).forEach(function (id) { this.sel.nodes[id] = true; }, this);
        (selected.edges || []).forEach(function (id) { this.sel.edges[id] = true; }, this);
      }
      this.byId = {};
      (this.graph.nodes || []).forEach(function (n) { this.byId[n.id] = n; }, this);
    },

    push: function (event, payload) {
      if (event === "flow:select" || event === "flow:open") this.markPending();
      if (this.el.dataset.target) this.pushEventTo(this.el.dataset.target, event, payload);
      else this.pushEvent(event, payload);
    },

    // Instant feedback while the server answers a selection: the element
    // named by `data-pending-target` (a side panel) gets `data-plf-pending`,
    // drawn faded. The server's next render drops the attribute (it is not
    // in its markup); a timer drops it when no render comes.
    markPending: function () {
      var sel = this.el.dataset.pendingTarget, target = null;
      try { target = sel && document.querySelector(sel); } catch (_e) { target = null; }
      if (!target) return;
      target.setAttribute("data-plf-pending", "");
      clearTimeout(this.pendingTimer);
      this.pendingTimer = setTimeout(function () { target.removeAttribute("data-plf-pending"); }, 1500);
    },

    // ── rendering ──────────────────────────────────────────────────────
    render: function () {
      this.applyView();
      this.renderNodes();
      this.renderEdges();
      this.renderMinimap();
      this.empty.textContent = (this.graph.nodes || []).length === 0 ? this.emptyText : "";
      this.empty.style.display = (this.graph.nodes || []).length === 0 && this.emptyText ? "flex" : "none";
    },

    applyView: function () {
      var v = this.view;
      this.layer.style.transform = "translate(" + v.x + "px," + v.y + "px) scale(" + v.zoom + ")";
      var g = 20 * v.zoom;
      this.el.style.backgroundSize = g + "px " + g + "px";
      this.el.style.backgroundPosition = v.x + "px " + v.y + "px";
      var lod = v.zoom < ICON_ZOOM ? "icon" : v.zoom < COMPACT_ZOOM ? "compact" : v.zoom >= DETAIL_ZOOM ? "detail" : "normal";
      if (this.lod !== lod) {
        if (this.lod) this.el.classList.remove("plf-lod-" + this.lod);
        this.el.classList.add("plf-lod-" + lod);
        this.lod = lod;
      }
    },

    nodeHeight: function (n) {
      var outs = (n.outputs || []).length + (n.error_port && (n.outputs || []).indexOf("error") < 0 ? 1 : 0);
      var ports = Math.max((n.inputs || []).length, outs, 1);
      return HEADER_H + Math.max(n.subtitle ? 80 : 46, ports * PORT_GAP + 14);
    },

    portY: function (n, side, port) {
      var list = side === "in" ? (n.inputs || []) : (n.outputs || []);
      var i = list.indexOf(port);
      if (port === "error" && side === "out" && i < 0) i = list.length;
      if (i < 0) i = 0;
      var extra = side === "out" && n.error_port && list.indexOf("error") < 0;
      var count = extra ? list.length + 1 : list.length;
      var body = this.nodeHeight(n) - HEADER_H;
      var start = HEADER_H + (body - (count - 1) * PORT_GAP) / 2;
      return start + i * PORT_GAP;
    },

    renderNodes: function () {
      var keep = {};
      var self = this;
      (this.graph.nodes || []).forEach(function (n) {
        keep[n.id] = true;
        var box = self.nodeLayer.querySelector('[data-node="' + CSS.escape(n.id) + '"]');
        var sig = JSON.stringify([n.name, n.subtitle, n.hint, n.detail, n.type_name, n.icon, n.color, n.kind, n.inputs, n.outputs, n.error_port, n.disabled]);
        if (!box || box.dataset.sig !== sig) {
          if (box) box.remove();
          box = self.buildNode(n);
          box.dataset.sig = sig;
          self.nodeLayer.appendChild(box);
        }
        var dragging = self.drag && self.drag.kind === "nodes" && self.drag.ids[n.id] && self.drag.pos[n.id];
        var at = dragging ? self.drag.pos[n.id] : { x: n.x || 0, y: n.y || 0 };
        box.style.left = at.x + "px";
        box.style.top = at.y + "px";
        var st = self.status[n.id];
        box.className = "plf-node" + (box.dataset.labelled ? " labelled" : "") + (box.dataset.detail ? " has-detail" : "") +
          (self.sel.nodes[n.id] ? " sel" : "") +
          (n.disabled ? " disabled" : "") + (st ? " st-" + st : "");
        var dot = box.querySelector(".plf-dot");
        dot.className = "plf-dot" + (st ? " st-" + st : "");
        dot.style.display = st ? "" : "none";
        dot.title = st || "";
        var badge = box.querySelector(".plf-badge");
        var b = self.badges[n.id];
        badge.textContent = b || "";
        badge.style.display = b ? "" : "none";
      });
      Array.prototype.slice.call(this.nodeLayer.children).forEach(function (c) {
        if (!keep[c.dataset.node]) c.remove();
      });
    },

    buildNode: function (n) {
      var box = el("div", "plf-node");
      box.dataset.node = n.id;
      if (n.color) box.style.setProperty("--plf-accent", n.color);
      box.style.height = this.nodeHeight(n) + "px";
      var head = el("div", "plf-head", box);
      var icon = el("span", "plf-icon " + (n.icon || "hero-cube"), head);
      icon.setAttribute("aria-hidden", "true");
      var title = el("span", "plf-title", head);
      title.textContent = n.name || n.id;
      title.title = (n.name || n.id) + (n.type_name && n.type_name !== n.name ? " — " + n.type_name : "");
      // Hovering the box explains what the node does (`hint`, else nothing).
      if (n.hint) box.title = (n.type_name || n.name || n.id) + "\n\n" + n.hint;
      var badge = el("span", "plf-badge", head);
      badge.style.display = "none";
      el("span", "plf-dot", head);
      var sub = el("div", "plf-sub", box);
      if (n.type_name && n.type_name !== n.name) {
        var k = el("div", "plf-kind", sub);
        k.textContent = n.type_name;
      }
      if (n.subtitle) {
        var s = el("div", "plf-text", sub);
        s.textContent = n.subtitle;
      }
      if (n.detail) {
        var d = el("div", "plf-detail", sub);
        d.textContent = n.detail;
        box.dataset.detail = "1";
      }
      var self = this;
      (n.inputs || []).forEach(function (p) {
        var port = el("div", "plf-port in", box);
        port.dataset.port = p;
        port.dataset.side = "in";
        port.style.top = (self.portY(n, "in", p) - 7) + "px";
        port.title = p;
      });
      var outs = (n.outputs || []).slice();
      if (n.error_port && outs.indexOf("error") < 0) outs.push("error");
      outs.forEach(function (p) {
        var port = el("div", "plf-port out" + (p === "error" ? " err" : ""), box);
        port.dataset.port = p;
        port.dataset.side = "out";
        var y = self.portY(n, "out", p);
        port.style.top = (y - 7) + "px";
        port.title = p;
        // A lone "out" needs no label; any named port gets one, in a column
        // the text keeps clear of (`labelled`).
        if (p !== "out" || outs.length > 1) {
          var lab = el("div", "plf-plabel" + (p === "error" ? " err" : ""), box);
          lab.textContent = p;
          lab.title = p;
          lab.style.top = y + "px";
          box.dataset.labelled = "1";
        }
      });
      return box;
    },

    anchor: function (nodeId, side, port) {
      var n = this.byId[nodeId];
      if (!n) return null;
      var pos = this.livePos(n);
      return { x: pos.x + (side === "out" ? NODE_W : 0), y: pos.y + this.portY(n, side, port) };
    },

    livePos: function (n) {
      if (this.drag && this.drag.kind === "nodes" && this.drag.ids[n.id]) {
        return { x: this.drag.pos[n.id].x, y: this.drag.pos[n.id].y };
      }
      return { x: n.x || 0, y: n.y || 0 };
    },

    renderEdges: function () {
      var g = this.edgeSvg;
      while (g.firstChild) g.removeChild(g.firstChild);
      var self = this;
      (this.graph.edges || []).forEach(function (e) {
        var a = self.anchor(e.from, "out", e.from_port || "out");
        var b = self.anchor(e.to, "in", e.to_port || "in");
        if (!a || !b) return;
        var d = curve(a.x, a.y, b.x, b.y);
        var hit = svg("path", { d: d, class: "plf-edge-hit" }, g);
        hit.dataset.edge = e.id;
        var st = self.edgeStatus[e.id];
        var path = svg("path", { d: d, class: "plf-edge" + (self.sel.edges[e.id] ? " sel" : "") + (st ? " " + st : "") }, g);
        path.dataset.edge = e.id;
      });
      if (this.drag && this.drag.kind === "wire") {
        var w = this.drag;
        svg("path", { d: curve(w.ax, w.ay, w.cx, w.cy), class: "plf-temp" }, g);
      }
      this.placeX();
    },

    placeX: function () {
      if (this.xButton) { this.xButton.remove(); this.xButton = null; }
      if (this.readonly) return;
      var ids = Object.keys(this.sel.edges);
      if (ids.length !== 1) return;
      var e = (this.graph.edges || []).find(function (x) { return x.id === ids[0]; });
      if (!e) return;
      var a = this.anchor(e.from, "out", e.from_port || "out");
      var b = this.anchor(e.to, "in", e.to_port || "in");
      if (!a || !b) return;
      var x = el("div", "plf-x", this.layer);
      x.textContent = "×";
      x.title = "Remove connection";
      x.style.left = (a.x + b.x) / 2 + "px";
      x.style.top = (a.y + b.y) / 2 + "px";
      var self = this;
      x.addEventListener("pointerdown", function (ev) {
        ev.stopPropagation();
        self.push("flow:delete", { nodes: [], edges: [e.id] });
      });
      this.xButton = x;
    },

    // ── tools & minimap ────────────────────────────────────────────────
    buildTools: function () {
      var tools = el("div", "plf-tools", this.el);
      var self = this;
      [["+", "Zoom in", function () { self.zoomBy(1.2); }],
       ["−", "Zoom out", function () { self.zoomBy(1 / 1.2); }],
       ["⤢", "Fit to screen", function () { self.fit(); }]].forEach(function (t) {
        var b = el("button", null, tools);
        b.type = "button";
        b.textContent = t[0];
        b.title = t[1];
        b.setAttribute("aria-label", t[1]);
        b.addEventListener("click", function (ev) { ev.stopPropagation(); t[2](); });
        b.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
      });
    },

    buildMinimap: function () {
      this.mini = svg("svg", { class: "plf-mini", viewBox: "0 0 180 120" }, this.el);
      var self = this;
      this.mini.addEventListener("pointerdown", function (ev) {
        ev.stopPropagation();
        if (!self.miniMap) return;
        var r = self.mini.getBoundingClientRect();
        var m = self.miniMap;
        // The viewBox (180×120) fills the content box, inside the border.
        var bw = self.mini.clientLeft || 0, bh = self.mini.clientTop || 0;
        var cw = (self.mini.clientWidth || 180), ch = (self.mini.clientHeight || 120);
        var vx = (ev.clientX - r.left - bw) * 180 / cw, vy = (ev.clientY - r.top - bh) * 120 / ch;
        var gx = (vx - m.ox) / m.s;
        var gy = (vy - m.oy) / m.s;
        var rect = self.el.getBoundingClientRect();
        self.view.x = rect.width / 2 - gx * self.view.zoom;
        self.view.y = rect.height / 2 - gy * self.view.zoom;
        self.applyView();
        self.renderMinimap();
        self.saveView();
      });
    },

    bounds: function () {
      var nodes = this.graph.nodes || [];
      if (nodes.length === 0) return null;
      var self = this;
      var b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
      nodes.forEach(function (n) {
        b.x1 = Math.min(b.x1, n.x || 0);
        b.y1 = Math.min(b.y1, n.y || 0);
        b.x2 = Math.max(b.x2, (n.x || 0) + NODE_W);
        b.y2 = Math.max(b.y2, (n.y || 0) + self.nodeHeight(n));
      });
      return b;
    },

    renderMinimap: function () {
      var m = this.mini;
      while (m.firstChild) m.removeChild(m.firstChild);
      var b = this.bounds();
      if (!b) { m.style.display = "none"; return; }
      var rect = this.el.getBoundingClientRect();
      var v = this.view;
      var vx1 = -v.x / v.zoom, vy1 = -v.y / v.zoom;
      var vx2 = vx1 + rect.width / v.zoom, vy2 = vy1 + rect.height / v.zoom;
      // Only while part of the graph is out of view: a map of what is
      // already all on screen is clutter.
      // A margin for ports and edges that stick out of the node boxes.
      var pad = 16 / v.zoom;
      var hidden = b.x1 - pad < vx1 || b.y1 - pad < vy1 || b.x2 + pad > vx2 || b.y2 + pad > vy2;
      m.style.display = hidden ? "" : "none";
      if (!hidden) return;
      var x1 = Math.min(b.x1, vx1), y1 = Math.min(b.y1, vy1);
      var x2 = Math.max(b.x2, vx2), y2 = Math.max(b.y2, vy2);
      var s = Math.min(170 / (x2 - x1 || 1), 110 / (y2 - y1 || 1));
      var ox = 5 - x1 * s, oy = 5 - y1 * s;
      this.miniMap = { s: s, ox: ox, oy: oy };
      var self = this;
      (this.graph.nodes || []).forEach(function (n) {
        svg("rect", { class: "n", x: ox + (n.x || 0) * s, y: oy + (n.y || 0) * s, width: NODE_W * s, height: self.nodeHeight(n) * s, rx: 2 }, m);
      });
      svg("rect", { class: "v", x: ox + vx1 * s, y: oy + vy1 * s, width: (vx2 - vx1) * s, height: (vy2 - vy1) * s }, m);
    },

    // ── viewport ───────────────────────────────────────────────────────
    // From the padding edge, where the layer is positioned (not the border box).
    toGraph: function (clientX, clientY) {
      var r = this.el.getBoundingClientRect();
      var left = r.left + this.el.clientLeft, top = r.top + this.el.clientTop;
      return { x: (clientX - left - this.view.x) / this.view.zoom, y: (clientY - top - this.view.y) / this.view.zoom };
    },

    zoomAt: function (factor, cx, cy) {
      var v = this.view;
      var z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
      var r = this.el.getBoundingClientRect();
      var px = cx - r.left, py = cy - r.top;
      v.x = px - (px - v.x) * (z / v.zoom);
      v.y = py - (py - v.y) * (z / v.zoom);
      v.zoom = z;
      this.applyView();
      this.renderMinimap();
      this.saveView();
    },

    zoomBy: function (f) {
      var r = this.el.getBoundingClientRect();
      this.zoomAt(f, r.left + r.width / 2, r.top + r.height / 2);
    },

    // `readable`: when the whole graph only fits below READABLE_ZOOM, show it
    // at that zoom from its left edge, centred vertically, instead.
    fit: function (readable) {
      var b = this.bounds();
      var r = this.el.getBoundingClientRect();
      if (!b || r.width === 0 || r.height === 0) {
        // Hidden or empty: fit again once the canvas has a size.
        if (b) this.needsFit = readable ? "readable" : true;
        this.view = { x: 40, y: 40, zoom: 1 };
        this.applyView();
        return;
      }
      this.needsFit = false;
      var pad = 60;
      var z = Math.min(1.2, (r.width - pad * 2) / (b.x2 - b.x1), (r.height - pad * 2) / (b.y2 - b.y1));
      z = Math.max(MIN_ZOOM, z);
      var x = (r.width - (b.x2 - b.x1) * z) / 2 - b.x1 * z;
      if (readable && z < READABLE_ZOOM) {
        z = READABLE_ZOOM;
        x = pad - b.x1 * z;
      }
      this.view = {
        zoom: z,
        x: x,
        y: (r.height - (b.y2 - b.y1) * z) / 2 - b.y1 * z
      };
      this.applyView();
      this.renderMinimap();
      this.saveView();
    },

    focusNode: function (id) {
      var n = this.byId[id];
      if (!n) return;
      var r = this.el.getBoundingClientRect();
      this.view.x = r.width / 2 - ((n.x || 0) + NODE_W / 2) * this.view.zoom;
      this.view.y = r.height / 2 - ((n.y || 0) + this.nodeHeight(n) / 2) * this.view.zoom;
      this.applyView();
      this.renderMinimap();
    },

    saveView: function () {
      var self = this;
      clearTimeout(this._vt);
      this._vt = setTimeout(function () {
        if (self.el.dataset.trackViewport === "true") self.push("flow:viewport", self.view);
      }, 400);
    },

    // ── interaction ────────────────────────────────────────────────────
    bind: function () {
      var self = this;
      var root = this.el;

      // A mouse wheel zooms at the pointer, and so does a pinch (ctrlKey);
      // a trackpad's two-finger scroll pans. A wheel scrolls by lines, or by
      // whole notches of 50px and more with nothing sideways; a trackpad by
      // small, uneven pixel steps, often sideways too.
      // Deltas in lines or pages are turned into pixels first. A pinch
      // (ctrl/meta) zooms by its size, as browsers report it. Events within
      // 60 ms of a pan are that pan going on (a trackpad's stream), so a
      // stray whole-number step inside it does not zoom. Shift pans sideways.
      root.addEventListener("wheel", function (ev) {
        ev.preventDefault();
        var unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
        var dx = ev.deltaX * unit, dy = ev.deltaY * unit;
        var now = Date.now();
        var inPan = now - (self._lastPan || 0) < 60;
        if (ev.ctrlKey || ev.metaKey) {
          self.zoomAt(Math.exp(-Math.max(-100, Math.min(100, dy)) / 100), ev.clientX, ev.clientY);
          return;
        }
        var notch = !inPan && !ev.shiftKey && ev.deltaX === 0 && ev.deltaY !== 0 &&
          (ev.deltaMode !== 0 || (Math.abs(ev.deltaY) >= 50 && Number.isInteger(ev.deltaY)));
        if (notch) {
          self.zoomAt(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX, ev.clientY);
          return;
        }
        if (ev.shiftKey && dx === 0) { dx = dy; dy = 0; }
        self._lastPan = now;
        self.view.x -= dx;
        self.view.y -= dy;
        self.applyView();
        self.renderMinimap();
        self.saveView();
      }, { passive: false });

      root.addEventListener("pointerdown", function (ev) { self.down(ev); });
      root.addEventListener("dblclick", function (ev) {
        var nodeEl = ev.target.closest(".plf-node");
        if (nodeEl) self.push("flow:open", { id: nodeEl.dataset.node });
      });
      this._move = function (ev) { self.move(ev); };
      this._up = function (ev) { self.up(ev); };
      this._cancel = function () { self.cancelDrag(); };
      this._keyup = function (e) { if (e.key === " ") self.space = false; };
      window.addEventListener("pointermove", this._move);
      window.addEventListener("pointerup", this._up);
      window.addEventListener("pointercancel", this._cancel);
      window.addEventListener("keyup", this._keyup);
      window.addEventListener("blur", this._cancel);

      root.addEventListener("keydown", function (ev) { self.key(ev); });

      root.addEventListener("dragover", function (ev) {
        if (self.readonly) return;
        if (Array.prototype.indexOf.call(ev.dataTransfer.types, "application/x-flow-type") >= 0) {
          ev.preventDefault();
          ev.dataTransfer.dropEffect = "copy";
        }
      });
      root.addEventListener("drop", function (ev) {
        if (self.readonly) return;
        var type = ev.dataTransfer.getData("application/x-flow-type");
        if (!type) return;
        ev.preventDefault();
        var p = self.toGraph(ev.clientX, ev.clientY);
        self.push("flow:add", { type: type, x: snap(p.x - NODE_W / 2), y: snap(p.y - 20) });
      });

      // Palette items anywhere on the page: <div draggable="true" data-flow-type="…">
      document.addEventListener("dragstart", this._dragstart = function (ev) {
        var item = ev.target.closest && ev.target.closest("[data-flow-type]");
        if (item) {
          ev.dataTransfer.setData("application/x-flow-type", item.dataset.flowType);
          ev.dataTransfer.effectAllowed = "copy";
        }
      });

      if (window.ResizeObserver) {
        this._ro = new ResizeObserver(function () {
          if (self.needsFit) self.fit(self.needsFit === "readable");
          self.renderMinimap();
        });
        this._ro.observe(root);
      }
    },

    down: function (ev) {
      if (ev.button !== 0 && ev.button !== 1) return;
      // One gesture at a time: a second pointer ends the first.
      if (this.drag) this.cancelDrag();
      this.el.focus({ preventScroll: true });
      var t = ev.target;
      var port = t.closest(".plf-port");
      var nodeEl = t.closest(".plf-node");
      var edgeId = t.dataset && t.dataset.edge;

      if (ev.button === 1 || (!nodeEl && !edgeId && !ev.shiftKey) || this.space) {
        this.drag = { kind: "pan", sx: ev.clientX, sy: ev.clientY, vx: this.view.x, vy: this.view.y, moved: false };
        this.el.style.cursor = "grabbing";
        return;
      }

      if (port && !this.readonly && port.dataset.side === "out") {
        ev.stopPropagation();
        var id = port.closest(".plf-node").dataset.node;
        var a = this.anchor(id, "out", port.dataset.port);
        var p = this.toGraph(ev.clientX, ev.clientY);
        this.drag = { kind: "wire", from: id, port: port.dataset.port, ax: a.x, ay: a.y, cx: p.x, cy: p.y };
        return;
      }

      if (edgeId) {
        this.sel = { nodes: {}, edges: {} };
        this.sel.edges[edgeId] = true;
        this.render();
        this.push("flow:select", { nodes: [], edges: [edgeId] });
        return;
      }

      if (nodeEl) {
        var nid = nodeEl.dataset.node;
        var selBefore = selKey(this.sel.nodes);
        if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
          if (this.sel.nodes[nid]) delete this.sel.nodes[nid]; else this.sel.nodes[nid] = true;
        } else if (!this.sel.nodes[nid]) {
          this.sel = { nodes: {}, edges: {} };
          this.sel.nodes[nid] = true;
        }
        this.sel.edges = {};
        var ids = {}, pos = {}, self = this;
        Object.keys(this.sel.nodes).forEach(function (k) {
          var n = self.byId[k];
          if (n) { ids[k] = true; pos[k] = { x: n.x || 0, y: n.y || 0 }; }
        });
        this.drag = { kind: "nodes", ids: ids, pos: pos, start: pos && JSON.parse(JSON.stringify(pos)), sx: ev.clientX, sy: ev.clientY, moved: false, clicked: nid, selChanged: selBefore !== selKey(this.sel.nodes) };
        this.render();
        return;
      }

      if (ev.shiftKey) {
        var g = this.toGraph(ev.clientX, ev.clientY);
        this.drag = { kind: "box", gx: g.x, gy: g.y, sx: ev.clientX, sy: ev.clientY };
        this.boxEl = el("div", "plf-box", this.el);
      }
    },

    move: function (ev) {
      var d = this.drag;
      if (!d) return;
      // Released outside the window: no pointerup came. Finish it here.
      if (ev.buttons === 0 && ev.pointerType === "mouse") { this.up(ev); return; }
      if (d.kind === "pan") {
        this.view.x = d.vx + ev.clientX - d.sx;
        this.view.y = d.vy + ev.clientY - d.sy;
        if (Math.abs(ev.clientX - d.sx) + Math.abs(ev.clientY - d.sy) > 3) d.moved = true;
        this.applyView();
        this.renderMinimap();
      } else if (d.kind === "nodes" && !this.readonly) {
        var dx = (ev.clientX - d.sx) / this.view.zoom, dy = (ev.clientY - d.sy) / this.view.zoom;
        if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        d.moved = true;
        var self = this;
        Object.keys(d.ids).forEach(function (id) {
          d.pos[id] = { x: snap(d.start[id].x + dx), y: snap(d.start[id].y + dy) };
          var box = self.nodeLayer.querySelector('[data-node="' + CSS.escape(id) + '"]');
          if (box) {
            box.style.left = d.pos[id].x + "px";
            box.style.top = d.pos[id].y + "px";
            box.classList.add("dragging");
          }
        });
        this.renderEdges();
      } else if (d.kind === "wire") {
        var p = this.toGraph(ev.clientX, ev.clientY);
        d.cx = p.x;
        d.cy = p.y;
        var hot = this.el.querySelector(".plf-port.hot");
        if (hot) hot.classList.remove("hot");
        var target = document.elementFromPoint(ev.clientX, ev.clientY);
        var port = target && target.closest && target.closest(".plf-port.in");
        if (port) port.classList.add("hot");
        this.renderEdges();
      } else if (d.kind === "box") {
        var r = this.el.getBoundingClientRect();
        var x1 = Math.min(d.sx, ev.clientX) - r.left, y1 = Math.min(d.sy, ev.clientY) - r.top;
        this.boxEl.style.left = x1 + "px";
        this.boxEl.style.top = y1 + "px";
        this.boxEl.style.width = Math.abs(ev.clientX - d.sx) + "px";
        this.boxEl.style.height = Math.abs(ev.clientY - d.sy) + "px";
        d.ex = ev.clientX;
        d.ey = ev.clientY;
      }
    },

    up: function (ev) {
      var d = this.drag;
      this.drag = null;
      this.el.style.cursor = "";
      if (!d) return;
      var self = this;

      if (d.kind === "pan") {
        if (!d.moved) {
          if (Object.keys(this.sel.nodes).length || Object.keys(this.sel.edges).length) {
            this.sel = { nodes: {}, edges: {} };
            this.render();
            this.push("flow:select", { nodes: [], edges: [] });
          }
        } else this.saveView();
      } else if (d.kind === "nodes") {
        Object.keys(d.ids).forEach(function (id) {
          var box = self.nodeLayer.querySelector('[data-node="' + CSS.escape(id) + '"]');
          if (box) box.classList.remove("dragging");
        });
        if (d.moved && !this.readonly) {
          var moves = Object.keys(d.ids).filter(function (id) { return self.byId[id]; }).map(function (id) {
            var n = self.byId[id];
            n.x = d.pos[id].x; n.y = d.pos[id].y;
            return { id: id, x: d.pos[id].x, y: d.pos[id].y };
          });
          if (d.selChanged) this.push("flow:select", { nodes: Object.keys(this.sel.nodes), edges: [] });
          if (moves.length) this.push("flow:move", { moves: moves });
        } else {
          this.push("flow:select", { nodes: Object.keys(this.sel.nodes), edges: [] });
        }
        this.render();
      } else if (d.kind === "wire") {
        var hot = this.el.querySelector(".plf-port.hot");
        if (hot) hot.classList.remove("hot");
        var target = document.elementFromPoint(ev.clientX, ev.clientY);
        var port = target && target.closest && target.closest(".plf-port.in");
        var onCanvas = target && this.el.contains(target) && !(target.closest && target.closest(".plf-mini, .plf-tools"));
        if (!this.byId[d.from]) {
          // The node it started from is gone.
        } else if (port && this.el.contains(port)) {
          var to = port.closest(".plf-node").dataset.node;
          if (to !== d.from) {
            this.push("flow:connect", { from: d.from, from_port: d.port, to: to, to_port: port.dataset.port });
          }
        } else if (onCanvas) {
          // Dropped on empty canvas: ask the server to offer a node there.
          var p = this.toGraph(ev.clientX, ev.clientY);
          this.push("flow:wire_dropped", { from: d.from, from_port: d.port, x: snap(p.x), y: snap(p.y - 20) });
        }
        this.renderEdges();
      } else if (d.kind === "box") {
        if (this.boxEl) { this.boxEl.remove(); this.boxEl = null; }
        if (d.ex === undefined) return;
        var g2 = this.toGraph(d.ex, d.ey);
        var bx1 = Math.min(d.gx, g2.x), by1 = Math.min(d.gy, g2.y);
        var bx2 = Math.max(d.gx, g2.x), by2 = Math.max(d.gy, g2.y);
        (this.graph.nodes || []).forEach(function (n) {
          var x = n.x || 0, y = n.y || 0;
          if (x + NODE_W > bx1 && x < bx2 && y + self.nodeHeight(n) > by1 && y < by2) self.sel.nodes[n.id] = true;
        });
        this.render();
        this.push("flow:select", { nodes: Object.keys(this.sel.nodes), edges: [] });
      }
    },

    // Ends a gesture without committing it: nodes go back, the box and the
    // wire vanish, nothing is sent.
    cancelDrag: function () {
      var d = this.drag;
      this.drag = null;
      this.el.style.cursor = "";
      if (!d) return;
      if (this.boxEl) { this.boxEl.remove(); this.boxEl = null; }
      var hot = this.el.querySelector(".plf-port.hot");
      if (hot) hot.classList.remove("hot");
      if (d.kind === "pan" && d.moved) this.saveView();
      this.render();
    },

    key: function (ev) {
      var tag = (ev.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || ev.target.isContentEditable) return;
      var mod = ev.metaKey || ev.ctrlKey;
      var k = ev.key.toLowerCase();
      if (k === " ") { ev.preventDefault(); this.space = true; return; }
      if (k === "escape" && this.drag) { this.cancelDrag(); return; }
      if (this.drag) { ev.preventDefault(); return; } // no edits mid-gesture
      if (k === "escape") {
        this.sel = { nodes: {}, edges: {} };
        this.render();
        this.push("flow:select", { nodes: [], edges: [] });
        return;
      }
      if (k === "f" && !mod) { ev.preventDefault(); this.fit(); return; }
      if (this.readonly) return;
      if (k === "delete" || k === "backspace") {
        ev.preventDefault();
        var nodes = Object.keys(this.sel.nodes), edges = Object.keys(this.sel.edges);
        if (nodes.length || edges.length) this.push("flow:delete", { nodes: nodes, edges: edges });
        this.sel = { nodes: {}, edges: {} };
      } else if (mod && k === "z") {
        ev.preventDefault();
        this.push(ev.shiftKey ? "flow:redo" : "flow:undo", {});
      } else if (mod && k === "y") {
        ev.preventDefault();
        this.push("flow:redo", {});
      } else if (mod && k === "a") {
        ev.preventDefault();
        var self = this;
        (this.graph.nodes || []).forEach(function (n) { self.sel.nodes[n.id] = true; });
        this.render();
        this.push("flow:select", { nodes: Object.keys(this.sel.nodes), edges: [] });
      } else if (mod && (k === "c" || k === "d")) {
        var ids = this.sel.nodes;
        var copied = {
          nodes: (this.graph.nodes || []).filter(function (n) { return ids[n.id]; }),
          edges: (this.graph.edges || []).filter(function (e) { return ids[e.from] && ids[e.to]; })
        };
        if (copied.nodes.length === 0) return;
        ev.preventDefault();
        // A copy, not the live objects a later drag moves.
        this.clip = JSON.parse(JSON.stringify(copied));
        if (k === "d") this.paste(30);
      } else if (mod && k === "v" && this.clip) {
        ev.preventDefault();
        this.paste(null);
      }
    },

    paste: function (offset) {
      var c = this.clip;
      var b = { x: Infinity, y: Infinity };
      c.nodes.forEach(function (n) { b.x = Math.min(b.x, n.x || 0); b.y = Math.min(b.y, n.y || 0); });
      var at;
      if (offset !== null) at = { x: b.x + offset, y: b.y + offset };
      else {
        var r = this.el.getBoundingClientRect();
        at = this.toGraph(r.left + r.width / 2 - 100, r.top + r.height / 2 - 40);
      }
      this.push("flow:paste", { nodes: c.nodes, edges: c.edges, x: snap(at.x), y: snap(at.y) });
    }
  };

  window.PhoenixLiveFlowHooks = { PhoenixLiveFlow: Hook };
})();
