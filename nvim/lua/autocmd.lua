require("utils")

-- create augroups
vim.api.nvim_create_augroup("misc", { clear = true })
vim.api.nvim_create_augroup("lightweight_mode", { clear = true })
vim.api.nvim_create_augroup('kitty_cursor', { clear = true })

-- Disable syntax after buffer and UI setup so startup settings do not override it.
vim.api.nvim_create_autocmd({ "UIEnter", "BufEnter" }, {
  callback = function()
    if vim.b.has_long_line then
      vim.bo.syntax = "OFF"
    end
  end,
  group = "lightweight_mode",
  pattern = "*",
})

-- highlight selection on yank
vim.api.nvim_create_autocmd("TextYankPost", {
  callback = function()
    vim.hl.on_yank()
  end,
  group = "misc",
  pattern = "*",
})

-- auto-strip trailing whitespace
vim.api.nvim_create_autocmd("BufWritePre", {
  callback = strip_trailng_whitespace,
  group = "misc",
  pattern = "*",
})

-- fix issue where cursor color doesn't change in kitty
-- https://github.com/neovim/neovim/issues/12626
vim.api.nvim_create_autocmd({"UIEnter", "Colorscheme"}, {
  group = "kitty_cursor",
  callback = function()
    vim.opt.guicursor = "n-v-c-sm:block-Cursor,i-ci-ve:ver25-Cursor,r-cr-o:hor20-Cursor"
  end,
})

-- disable resource-intensive features on minified files
vim.api.nvim_create_autocmd({ "BufReadPost" }, {
  callback = function()
    vim.b.has_long_line = buf_has_long_line()
    if vim.b.has_long_line then
      print("Minified file detected: Entering lightweight mode")

      vim.treesitter.stop(0)
      vim.bo.indentexpr = ""

      vim.opt_local.cursorline = false
      vim.opt_local.spell = false
    end
  end,
  group = "lightweight_mode",
  pattern = "*",
})
