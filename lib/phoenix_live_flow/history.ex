defmodule PhoenixLiveFlow.History do
  @moduledoc """
  Undo and redo for a graph kept on the server. Push the graph *before* each
  change; `undo/2` hands back the previous one and keeps the current for
  `redo/2`. At most `limit` steps (100) are kept.
  """

  @type t :: %__MODULE__{past: list(), future: list(), limit: pos_integer()}

  defstruct past: [], future: [], limit: 100

  @doc "An empty history keeping at most `limit` steps."
  @spec new(pos_integer()) :: t()
  def new(limit \\ 100), do: %__MODULE__{limit: limit}

  @doc "Records `graph` (the one about to change) and clears what could be redone."
  @spec push(t(), term()) :: t()
  def push(%__MODULE__{} = h, graph),
    do: %{h | past: Enum.take([graph | h.past], h.limit), future: []}

  @doc """
  The graph before the last change, `{:ok, previous, history}`, keeping
  `current` for redo; `{:none, history}` when there is nothing to undo.
  """
  @spec undo(t(), term()) :: {:ok, term(), t()} | {:none, t()}
  def undo(%__MODULE__{past: [prev | rest]} = h, current),
    do: {:ok, prev, %{h | past: rest, future: [current | h.future]}}

  def undo(%__MODULE__{} = h, _current), do: {:none, h}

  @doc "The graph undo went back from, `{:ok, next, history}`, or `{:none, history}`."
  @spec redo(t(), term()) :: {:ok, term(), t()} | {:none, t()}
  def redo(%__MODULE__{future: [next | rest]} = h, current),
    do: {:ok, next, %{h | future: rest, past: [current | h.past]}}

  def redo(%__MODULE__{} = h, _current), do: {:none, h}

  @doc "Whether there is a step to undo."
  @spec can_undo?(t()) :: boolean()
  def can_undo?(%__MODULE__{past: p}), do: p != []

  @doc "Whether there is a step to redo."
  @spec can_redo?(t()) :: boolean()
  def can_redo?(%__MODULE__{future: f}), do: f != []
end
