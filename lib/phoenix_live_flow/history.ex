defmodule PhoenixLiveFlow.History do
  @moduledoc """
  Undo and redo for a graph kept on the server. Push the graph *before* each
  change; `undo/2` hands back the previous one and keeps the current for
  `redo/2`. At most `limit` steps (100) are kept.
  """

  defstruct past: [], future: [], limit: 100

  def new(limit \\ 100), do: %__MODULE__{limit: limit}

  def push(%__MODULE__{} = h, graph),
    do: %{h | past: Enum.take([graph | h.past], h.limit), future: []}

  def undo(%__MODULE__{past: [prev | rest]} = h, current),
    do: {:ok, prev, %{h | past: rest, future: [current | h.future]}}

  def undo(%__MODULE__{} = h, _current), do: {:none, h}

  def redo(%__MODULE__{future: [next | rest]} = h, current),
    do: {:ok, next, %{h | future: rest, past: [current | h.past]}}

  def redo(%__MODULE__{} = h, _current), do: {:none, h}

  def can_undo?(%__MODULE__{past: p}), do: p != []
  def can_redo?(%__MODULE__{future: f}), do: f != []
end
