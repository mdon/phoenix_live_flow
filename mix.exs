defmodule PhoenixLiveFlow.MixProject do
  use Mix.Project

  @version "0.1.0"
  @description "Node-graph canvas for Phoenix LiveView: nodes with typed ports, wiring, pan and zoom, minimap, undo, and a live overlay for running workflows"
  @source_url "https://github.com/mdon/phoenix_live_flow"

  def project do
    [
      app: :phoenix_live_flow,
      version: @version,
      description: @description,
      elixir: "~> 1.15",
      start_permanent: Mix.env() == :prod,
      deps: deps(),
      package: package(),
      docs: docs(),
      aliases: aliases(),
      name: "PhoenixLiveFlow",
      source_url: @source_url
    ]
  end

  defp aliases do
    [
      precommit: ["format", "compile --warnings-as-errors --force", "credo --strict", "test"],
      # The hook in a real browser: needs Node and Playwright with Chromium.
      "test.js": ["cmd node --test test/js/hook_test.mjs"]
    ]
  end

  def application, do: [extra_applications: [:logger]]

  def cli, do: [preferred_envs: [precommit: :test]]

  defp deps do
    [
      {:phoenix_live_view, "~> 1.0"},
      {:phoenix, "~> 1.7"},
      {:jason, "~> 1.4"},
      {:ex_doc, "~> 0.34", only: :dev, runtime: false},
      {:credo, "~> 1.7", only: [:dev, :test], runtime: false},
      {:lazy_html, ">= 0.1.0", only: :test}
    ]
  end

  defp package do
    [
      name: "phoenix_live_flow",
      maintainers: ["mdon"],
      licenses: ["MIT"],
      links: %{"GitHub" => @source_url},
      files: ~w(lib priv/static/assets .formatter.exs mix.exs README.md LICENSE CHANGELOG.md)
    ]
  end

  defp docs do
    [main: "readme", extras: ["README.md", "CHANGELOG.md"], source_ref: "v#{@version}"]
  end
end
