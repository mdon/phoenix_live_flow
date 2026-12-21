defmodule PhoenixLiveFlowTest do
  use ExUnit.Case, async: true

  import Phoenix.LiveViewTest

  alias PhoenixLiveFlow.{History, Layout}

  test "the canvas carries the graph and its overlay as data" do
    html =
      render_component(&PhoenixLiveFlow.canvas/1,
        id: "c",
        graph: %{nodes: [%{id: "a", name: "A", x: 0, y: 0}], edges: []},
        status: %{"a" => "running"},
        readonly: true
      )

    assert html =~ ~s(phx-hook="PhoenixLiveFlow")
    assert html =~ ~s(data-readonly="true")
    assert html =~ "&quot;running&quot;"
  end

  test "layout puts sources left of their targets" do
    nodes = for id <- ~w(a b c d), do: %{id: id}

    edges = [
      %{from: "a", to: "b"},
      %{from: "a", to: "c"},
      %{from: "b", to: "d"},
      %{from: "c", to: "d"}
    ]

    pos = Layout.layered(nodes, edges)
    assert elem(pos["a"], 0) < elem(pos["b"], 0)
    assert elem(pos["b"], 0) == elem(pos["c"], 0)
    assert elem(pos["d"], 0) > elem(pos["c"], 0)
    refute pos["b"] == pos["c"]
  end

  test "history undoes and redoes" do
    h = History.new() |> History.push(1) |> History.push(2)
    assert {:ok, 2, h} = History.undo(h, 3)
    assert {:ok, 1, h} = History.undo(h, 2)
    assert {:none, _} = History.undo(h, 1)
    assert {:ok, 2, _} = History.redo(h, 1)
  end

  doctest PhoenixLiveFlow.Layout

  test "the canvas passes a style nonce on to the hook" do
    html =
      render_component(&PhoenixLiveFlow.canvas/1,
        id: "f",
        graph: %{nodes: [], edges: []},
        style_nonce: "n0nce"
      )

    assert html =~ ~s(data-style-nonce="n0nce")
  end

  test "layout places every node of a cycle and ignores edges to unknown nodes" do
    pos =
      PhoenixLiveFlow.Layout.layered(
        [%{id: "a"}, %{id: "b"}, %{id: "c"}],
        [
          %{from: "a", to: "b"},
          %{from: "b", to: "c"},
          %{from: "c", to: "b"},
          %{from: "c", to: "zz"}
        ]
      )

    assert Map.keys(pos) |> Enum.sort() == ["a", "b", "c"]
    assert elem(pos["a"], 0) < elem(pos["b"], 0)
  end

  test "history keeps at most its limit, and a new change clears redo" do
    h = Enum.reduce(1..5, History.new(3), &History.push(&2, &1))
    assert length(h.past) == 3

    {:ok, 5, h} = History.undo(h, 6)
    assert History.can_redo?(h)
    refute History.push(h, 5) |> History.can_redo?()
    assert {:none, _} = History.redo(History.new(), :g)
  end
end
