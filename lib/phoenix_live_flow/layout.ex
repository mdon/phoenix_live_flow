defmodule PhoenixLiveFlow.Layout do
  @moduledoc """
  Left-to-right layered layout: each node's column is its longest path from a
  source, rows are ordered by the average row of their sources (a few
  barycenter sweeps) to cut crossings. Returns `%{id => {x, y}}`.

  Nodes and edges are maps with `id` / `from` / `to` keys (atom or string);
  `heights: %{id => px}` spaces taller nodes.
  """

  @col 300
  @row 40

  @doc """
  Positions for `nodes`, columns left to right by the longest path from a
  source. Edges naming a node not in `nodes` are ignored; nodes on a cycle
  are still placed (pushed to the right), never looped over forever. Options: `heights:` (`%{id => px}`), `height:` (the
  default node height, 110), `origin:` (`{x, y}` of the first column, `{0, 0}`).

      iex> PhoenixLiveFlow.Layout.layered([%{id: "a"}, %{id: "b"}], [%{from: "a", to: "b"}])
      %{"a" => {0, 0}, "b" => {300, 0}}
  """
  @spec layered([map()], [map()], keyword()) :: %{optional(term()) => {number(), number()}}
  def layered(nodes, edges, opts \\ []) do
    ids = Enum.map(nodes, &get(&1, :id))

    edges =
      Enum.map(edges, &{get(&1, :from), get(&1, :to)})
      |> Enum.filter(fn {a, b} -> a in ids and b in ids end)

    heights = opts[:heights] || %{}
    default_h = opts[:height] || 110
    {x0, y0} = opts[:origin] || {0, 0}

    rank = ranks(ids, edges)
    columns = ids |> Enum.group_by(&rank[&1]) |> Enum.sort_by(&elem(&1, 0))
    order = sweep(columns, edges, 4)

    Enum.reduce(order, %{}, fn {col, column_ids}, acc ->
      {acc, _} =
        Enum.reduce(column_ids, {acc, y0}, fn id, {acc, y} ->
          h = Map.get(heights, id, default_h)
          {Map.put(acc, id, {x0 + col * @col, y}), y + h + @row}
        end)

      acc
    end)
  end

  defp ranks(ids, edges) do
    incoming = Enum.group_by(edges, &elem(&1, 1), &elem(&1, 0))

    Enum.reduce(1..max(length(ids), 1), Map.new(ids, &{&1, 0}), fn _, rank ->
      Map.new(ids, &{&1, rank_of(&1, incoming, rank, length(ids))})
    end)
  end

  defp rank_of(id, incoming, rank, cap) do
    r = incoming |> Map.get(id, []) |> Enum.map(&(rank[&1] + 1)) |> Enum.max(fn -> 0 end)
    min(r, cap)
  end

  defp sweep(columns, _edges, 0), do: columns

  defp sweep(columns, edges, n) do
    {_, columns} =
      Enum.reduce(columns, {%{}, []}, fn {col, ids}, {pos, acc} ->
        sorted =
          ids
          |> Enum.with_index()
          |> Enum.sort_by(fn {id, i} -> barycenter(id, i, edges, pos) end)
          |> Enum.map(&elem(&1, 0))

        pos =
          sorted |> Enum.with_index() |> Enum.reduce(pos, fn {id, i}, p -> Map.put(p, id, i) end)

        {pos, acc ++ [{col, sorted}]}
      end)

    sweep(columns, edges, n - 1)
  end

  defp barycenter(id, i, edges, pos) do
    parents = for {a, ^id} <- edges, Map.has_key?(pos, a), do: pos[a]
    if parents == [], do: i, else: Enum.sum(parents) / length(parents)
  end

  defp get(map, key), do: Map.get(map, key, Map.get(map, Atom.to_string(key)))
end
