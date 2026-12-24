-- Check lines in batches to limit memory usage and stop at the first long line.
function buf_has_long_line()
  local count = vim.api.nvim_buf_line_count(0)
  local batch = 256
  for start = 0, count - 1, batch do
    local lines = vim.api.nvim_buf_get_lines(0, start, math.min(start + batch, count), true)
    for _, line in ipairs(lines) do
      if #line > 1000 then
        return true
      end
    end
  end
  return false
end

-- strip current buffer of trailing whitespace
function strip_trailng_whitespace()
  local cursor = vim.api.nvim_win_get_cursor(0)
  vim.api.nvim_command("%s/\\s\\+$//e")
  vim.api.nvim_win_set_cursor(0, cursor)
end
