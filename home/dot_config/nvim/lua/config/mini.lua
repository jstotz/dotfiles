-- Common defaults; explicit preferences in options.lua take precedence.
require("mini.basics").setup({
  mappings = { basic = false, option_toggle_prefix = "", windows = false, move_with_alt = false },
})
require("mini.surround").setup()
require("mini.ai").setup()
-- Show changes against the Git index in the gutter beside line numbers.
require("mini.diff").setup({
  view = {
    style = "sign",
  },
})
vim.keymap.set("n", "<leader>go", function()
  MiniDiff.toggle_overlay()
end, { desc = "Toggle diff overlay" })

-- Mark test files with their own icon so they stand apart from the
-- implementation they cover. Compound extensions match on their last parts,
-- so "foo.integration.test.ts" resolves through "test.ts".
local test_icon = { glyph = "󰙨", hl = "MiniIconsYellow" }
local test_extensions = {}
for _, kind in ipairs({ "test", "spec" }) do
  for _, ext in ipairs({ "ts", "tsx", "js", "jsx", "mts", "cts", "mjs", "cjs" }) do
    test_extensions[kind .. "." .. ext] = test_icon
  end
end
require("mini.icons").setup({ extension = test_extensions })
MiniIcons.mock_nvim_web_devicons()
require("mini.statusline").setup()
require("mini.pick").setup({
  window = {
    config = function()
      return { width = vim.o.columns }
    end,
  },
})
require("mini.extra").setup()
require("mini.files").setup()
vim.ui.select = MiniPick.ui_select

-- Path pickers drop leading directories when a path is wider than the window,
-- so the file name, where tests and implementations differ, stays visible.
-- Matching still runs on the full path; only the displayed text is shortened.
local function shorten_path(path, width)
  if vim.fn.strdisplaywidth(path) <= width then
    return path
  end
  local rest = path
  while true do
    local slash = rest:find("/", 1, true)
    if not slash then
      break
    end
    rest = rest:sub(slash + 1)
    local candidate = "…/" .. rest
    if vim.fn.strdisplaywidth(candidate) <= width then
      return candidate
    end
  end
  local chars = vim.fn.strchars(path)
  return "…" .. vim.fn.strcharpart(path, chars - math.max(width - 1, 0))
end

local function show_paths(buf_id, items, query)
  local win_id = vim.fn.bufwinid(buf_id)
  -- Leave room for the icon and its trailing space.
  local width = (win_id == -1 and vim.o.columns or vim.api.nvim_win_get_width(win_id)) - 2
  local shown = vim.tbl_map(function(item)
    return { text = shorten_path(item, width), path = item }
  end, items)
  MiniPick.default_show(buf_id, shown, query, { show_icons = true })
end

local path_picker_opts = { source = { show = show_paths } }

vim.keymap.set("n", "<leader>ff", function()
  MiniPick.builtin.files(nil, path_picker_opts)
end, { desc = "Find files" })
vim.keymap.set("n", "<leader>fw", MiniPick.builtin.grep_live, { desc = "Search project text" })
vim.keymap.set("n", "<leader>fb", MiniPick.builtin.buffers, { desc = "Find buffers" })
vim.keymap.set("n", "<leader>fo", function()
  MiniExtra.pickers.oldfiles({ current_dir = true }, path_picker_opts)
end, { desc = "Recent project files" })
vim.keymap.set("n", "<leader>fh", MiniPick.builtin.help, { desc = "Search help" })
vim.keymap.set("n", "<leader>ld", MiniExtra.pickers.diagnostic, { desc = "Find diagnostics" })
vim.keymap.set("n", "-", function()
  local file = vim.api.nvim_buf_get_name(0)
  MiniFiles.open(vim.uv.fs_stat(file) and file or vim.fn.getcwd())
end, { desc = "Browse directory" })

require("mini.clue").setup({
  triggers = { { mode = { "n", "x" }, keys = "<Leader>" } },
  clues = {
    { mode = { "n", "x" }, keys = "<Leader>a", desc = "+Agent" },
    { mode = "n", keys = "<Leader>f", desc = "+Files" },
    { mode = "n", keys = "<Leader>g", desc = "+Git" },
    { mode = { "n", "x" }, keys = "<Leader>l", desc = "+LSP" },
    { mode = "n", keys = "<Leader>u", desc = "+Toggles" },
  },
  window = { delay = 300 },
})
