# PhoenixLiveFlow

A node-graph canvas for Phoenix LiveView: nodes with typed input and output
ports, curved connections, pan and zoom, box and multi-select, drag to move,
drag from a port to connect, palette drag-and-drop, copy / paste / duplicate,
server-side undo and redo, a minimap, fit-to-screen, keyboard control, and a
live overlay that colours nodes and connections by status. Made for editing
workflows and watching them run.

The server owns the graph and the hook owns the pixels: render
`<PhoenixLiveFlow.canvas id="…" graph={…} />`, handle the `flow:*` events,
change your graph and render again. See `PhoenixLiveFlow` for the events and
the display graph, `PhoenixLiveFlow.Layout` for automatic layout and
`PhoenixLiveFlow.History` for undo.

## Installation

```elixir
{:phoenix_live_flow, "~> 0.1"}
```

Register the hook from `priv/static/assets/phoenix_live_flow.js` (it sets
`window.PhoenixLiveFlowHooks`):

```js
import "../../deps/phoenix_live_flow/priv/static/assets/phoenix_live_flow.js"
let liveSocket = new LiveSocket("/live", Socket, {
  hooks: {...window.PhoenixLiveFlowHooks, ...myHooks}
})
```

PhoenixKit modules list it in `js_sources/0` instead.

Icons are CSS classes: `hero-*` names need the heroicons Tailwind plugin
that `mix phx.new` sets up. Under a Content-Security-Policy that allows
styles by nonce only, pass the nonce as `style_nonce={...}` or put it in
`<meta name="csp-nonce" content="...">`.

## Usage

```elixir
defmodule MyAppWeb.FlowLive do
  use MyAppWeb, :live_view
  alias PhoenixLiveFlow.History

  def mount(_params, _session, socket) do
    graph = %{
      nodes: [
        %{id: "a", name: "Start", x: 0, y: 0, inputs: [], outputs: ["out"], icon: "hero-play"},
        %{id: "b", name: "Describe", x: 300, y: 0, inputs: ["in"], outputs: ["out"]}
      ],
      edges: [%{id: "e1", from: "a", from_port: "out", to: "b", to_port: "in"}]
    }

    {:ok, assign(socket, graph: graph, history: History.new())}
  end

  def render(assigns) do
    ~H"""
    <PhoenixLiveFlow.canvas id="flow" graph={@graph} class="h-[70vh]" />
    """
  end

  def handle_event("flow:move", %{"moves" => moves}, socket) do
    at = Map.new(moves, &{&1["id"], {&1["x"], &1["y"]}})

    change(socket, fn g ->
      update_in(g.nodes, fn nodes ->
        Enum.map(nodes, fn n ->
          case at[n.id] do
            {x, y} -> %{n | x: x, y: y}
            nil -> n
          end
        end)
      end)
    end)
  end

  def handle_event("flow:connect", %{"from" => f, "from_port" => fp, "to" => t, "to_port" => tp}, socket) do
    edge = %{id: "e#{System.unique_integer([:positive])}", from: f, from_port: fp, to: t, to_port: tp}
    change(socket, &update_in(&1.edges, fn edges -> edges ++ [edge] end))
  end

  def handle_event("flow:delete", %{"nodes" => ns, "edges" => es}, socket) do
    change(socket, fn g ->
      %{
        g
        | nodes: Enum.reject(g.nodes, &(&1.id in ns)),
          edges: Enum.reject(g.edges, &(&1.id in es or &1.from in ns or &1.to in ns))
      }
    end)
  end

  def handle_event("flow:undo", _, socket) do
    case History.undo(socket.assigns.history, socket.assigns.graph) do
      {:ok, graph, history} -> {:noreply, assign(socket, graph: graph, history: history)}
      {:none, _} -> {:noreply, socket}
    end
  end

  def handle_event(_event, _params, socket), do: {:noreply, socket}

  # Every change: remember the graph before it, then render the new one.
  defp change(socket, fun) do
    %{graph: graph, history: history} = socket.assigns
    {:noreply, assign(socket, graph: fun.(graph), history: History.push(history, graph))}
  end
end
```

The other events (`flow:select`, `flow:open`, `flow:add`, `flow:paste`,
`flow:wire_dropped`, `flow:redo`, `flow:viewport`) and the display graph's
fields are in `PhoenixLiveFlow`'s docs. `PhoenixLiveFlow.Layout.layered/3`
lays a graph out automatically.

## Keyboard

Delete / Backspace removes the selection, Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Y)
undo and redo, Ctrl/⌘+C / V / D copy, paste and duplicate, Ctrl/⌘+A selects
all, F fits the graph to the screen, Escape clears the selection, Space+drag or
the middle button pans, a mouse wheel zooms at the pointer (a trackpad's
two-finger scroll pans, a pinch or Ctrl/⌘+wheel zooms, Shift+wheel pans
sideways), Shift+drag selects by area.

## License

MIT

## Development

`mix precommit` (format, compile, credo, the Elixir tests). `mix test.js`
runs the hook in a real browser (Node with Playwright and its Chromium).
