defmodule PhoenixLiveFlow do
  @moduledoc """
  A node-graph canvas for Phoenix LiveView: nodes with input and output ports,
  curved connections, pan and zoom, box and multi-select, drag to move, drag
  from a port to connect, palette drag-and-drop, copy / paste / duplicate,
  undo and redo (the server's), a minimap, fit-to-screen, and a live overlay
  that colours nodes and connections by status — for editing a workflow and
  for watching one run.

  The server owns the graph; the hook owns pixels. Render the canvas with the
  graph as data, handle the `flow:*` events it sends, change your graph, and
  render again:

      <PhoenixLiveFlow.canvas
        id="editor"
        graph={@display}
        status={@statuses}
        selected={@selected}
        class="h-[70vh]"
      />

      def handle_event("flow:move", %{"moves" => moves}, socket), do: …
      def handle_event("flow:connect", %{"from" => f, "from_port" => fp, "to" => t, "to_port" => tp}, socket), do: …

  Events: `flow:move` `%{"moves" => [%{"id", "x", "y"}]}`, `flow:connect`,
  `flow:delete` `%{"nodes", "edges"}`, `flow:select` `%{"nodes", "edges"}`,
  `flow:open` `%{"id"}` (double-click), `flow:add` `%{"type", "x", "y"}`
  (palette drop), `flow:paste` `%{"nodes", "edges", "x", "y"}`,
  `flow:wire_dropped` `%{"from", "from_port", "x", "y"}` (a connection let go
  on empty canvas), `flow:undo`, `flow:redo`, `flow:viewport` (only with
  `track_viewport`). Push `"flow:fit"` or `"flow:focus"` (`%{id: …}`) to the
  hook to move the view.

  A palette item is any element with `draggable="true"` and
  `data-flow-type="…"`; dropping it on the canvas sends `flow:add`.

  ## Display graph

      %{nodes: [%{id:, name:, x:, y:, inputs: ["in"], outputs: ["out"],
                  icon: "hero-…", color: "#…", type_name:, subtitle:, hint:, detail:,
                  error_port: false, disabled: false}],
        edges: [%{id:, from:, from_port:, to:, to_port:}]}

  `hint` is the node's tooltip. `detail` is longer text shown in the box
  only when zoomed in close (from 1.6×); zoomed out below 0.6× a node shows
  its icon and name large, and below 0.35× its icon alone. A mouse wheel
  zooms at the pointer; a trackpad's two-finger scroll pans and a pinch
  zooms; dragging the empty canvas pans.

  `status` maps node ids to `running`, `ready`, `waiting`, `succeeded`,
  `failed`, `skipped` or `cancelled`; `edge_status` edge ids to `live`,
  `dead` or `flow` (animated); `badges` node ids to a short text ("3/5").

  The bundle is `priv/static/assets/phoenix_live_flow.js`, exposing
  `window.PhoenixLiveFlowHooks.PhoenixLiveFlow`; it injects its own styles
  and draws with daisyUI's colour variables when they exist. Under a
  Content-Security-Policy that allows styles by nonce only, pass the nonce
  as `style_nonce` (or put it in `<meta name="csp-nonce" content="…">`);
  inside PhoenixKit, `PhoenixKitInternals.adoptStyle` stamps it.

  Icons are CSS classes on a `<span>`: `hero-*` names need the heroicons
  Tailwind plugin that Phoenix's generator sets up (and that PhoenixKit
  has). Any other icon set works the same way: give its class names as
  `icon`. Without one, a node's icon slot is empty.
  """

  use Phoenix.Component

  attr(:id, :string, required: true)
  attr(:graph, :map, required: true, doc: "the display graph")
  attr(:status, :map, default: %{})
  attr(:edge_status, :map, default: %{})
  attr(:badges, :map, default: %{})
  attr(:selected, :map, default: nil, doc: "%{nodes: [id], edges: [id]} to set the selection")
  attr(:readonly, :boolean, default: false)
  attr(:target, :any, default: nil, doc: "a phx-target for the events (a LiveComponent)")
  attr(:empty, :string, default: "", doc: "text shown on an empty canvas")
  attr(:viewport, :map, default: nil, doc: "%{x:, y:, zoom:} to start from")
  attr(:track_viewport, :boolean, default: false)
  attr(:class, :string, default: "h-[600px]")

  attr(:style_nonce, :string,
    default: nil,
    doc: "the page's style nonce, for a nonce CSP (else `<meta name=\"csp-nonce\">` is read)"
  )

  attr(:rest, :global)

  def canvas(assigns) do
    assigns =
      assigns
      |> assign(:graph_json, Jason.encode!(assigns.graph))
      |> assign(:status_json, Jason.encode!(assigns.status))
      |> assign(:edge_status_json, Jason.encode!(assigns.edge_status))
      |> assign(:badges_json, Jason.encode!(assigns.badges))
      |> assign(:selected_json, assigns.selected && Jason.encode!(assigns.selected))
      |> assign(:viewport_json, assigns.viewport && Jason.encode!(assigns.viewport))
      |> assign(:target_attr, target_attr(assigns.target))

    ~H"""
    <div
      id={@id}
      phx-hook="PhoenixLiveFlow"
      phx-update="ignore"
      class={["rounded-box border border-base-300", @class]}
      role="application"
      aria-label="Workflow canvas"
      data-graph={@graph_json}
      data-status={@status_json}
      data-edge-status={@edge_status_json}
      data-badges={@badges_json}
      data-selected={@selected_json}
      data-readonly={to_string(@readonly)}
      data-target={@target_attr}
      data-empty={@empty}
      data-viewport={@viewport_json}
      data-track-viewport={to_string(@track_viewport)}
      data-style-nonce={@style_nonce}
      {@rest}
    >
    </div>
    """
  end

  defp target_attr(nil), do: nil
  defp target_attr(%Phoenix.LiveComponent.CID{cid: cid}), do: to_string(cid)
  defp target_attr(other), do: to_string(other)
end
