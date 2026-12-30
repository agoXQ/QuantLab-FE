export function locatedPage(all, params) {
  const size = Number(params.get('page_size'));
  const step = Number(params.get('step'));
  const anchor = all.findIndex((s) => s.stock_code === params.get('anchor_code')) + 1;
  const boundary = anchor + step < 1 || anchor + step > all.length;
  const position = !anchor || boundary ? anchor : anchor + step;
  const page = position ? Math.ceil(position / size) : 1;
  return {
    items: all.slice((page - 1) * size, page * size),
    total: all.length,
    page,
    page_size: size,
    location: {
      anchor_position: anchor,
      position,
      status: !anchor ? 'missing' : boundary ? 'boundary' : 'found',
    },
  };
}

export async function selectScope(page, name) {
  await page.locator('.stock-list-controls .ant-select').click();
  await page.locator('.ant-select-item-option-content').getByText(name, { exact: true }).click();
}
