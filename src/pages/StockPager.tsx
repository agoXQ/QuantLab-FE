import { Fragment, useState } from 'react';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { pageNumber, pageNumbers } from '@/utils/stocks';

export interface Pager {
  page: number;
  pages: number;
  busy: boolean;
  retry?: () => void;
  go: (page: number) => void;
}

export default function StockPager({ page, pages, busy, retry, go }: Pager) {
  const [raw, setRaw] = useState('');
  const [invalid, setInvalid] = useState(false);
  const numbers = pageNumbers(page, pages);
  return (
    <nav className="stock-pager" aria-label="股票分页" aria-busy={busy}>
      {pages > 0 && (
        <>
          <div className="stock-pages">
            <button type="button" disabled={busy || page === 1} aria-label="上一页" onClick={() => go(page - 1)}>
              <LeftOutlined />
            </button>
            {numbers.map((n, i) => (
              <Fragment key={n}>
                {i > 0 && n - numbers[i - 1] > 1 && <span aria-hidden>…</span>}
                <button
                  type="button"
                  aria-current={n === page ? 'page' : undefined}
                  disabled={busy || n === page}
                  onClick={() => go(n)}
                >
                  {n}
                </button>
              </Fragment>
            ))}
            <button
              type="button"
              disabled={busy || page === pages}
              aria-label="下一页"
              onClick={() => go(page + 1)}
            >
              <RightOutlined />
            </button>
          </div>
          {retry ? (
            <div role="alert">
              加载失败{' '}
              <button type="button" onClick={retry}>
                重试翻页
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (busy) return;
                const n = pageNumber(raw, pages);
                setInvalid(!n);
                if (n) {
                  setRaw('');
                  go(n);
                }
              }}
            >
              {invalid ? <span role="alert">请输入 1–{pages}</span> : <span>共 {pages} 页</span>}
              <input
                aria-label="跳至页码"
                placeholder="页码"
                inputMode="numeric"
                aria-invalid={invalid}
                value={raw}
                onChange={(e) => {
                  setRaw(e.target.value);
                  setInvalid(false);
                }}
                disabled={busy}
              />
              <button disabled={busy}>跳转</button>
            </form>
          )}
        </>
      )}
    </nav>
  );
}
