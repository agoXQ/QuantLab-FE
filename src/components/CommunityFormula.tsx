import { useQuery } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { communityApi } from '@/api/community';
import { useTokenStore } from '@/store/auth';
import { formulaProfileLabel } from '@/dsl/profile';

export function useCommunityFormula(intent: 'screen' | 'train') {
  const [params] = useSearchParams();
  const viewer = useTokenStore((s) => s.userId);
  const id = Number(params.get('community_id'));
  const active = params.has('community_id');
  const valid =
    Number.isSafeInteger(id) &&
    id > 0 &&
    !params.has('strategy_id') &&
    !params.has('version_id') &&
    params.getAll('community_id').length === 1;
  const query = useQuery({
    queryKey: ['community-source', viewer, id],
    queryFn: ({ signal }) => communityApi.source(viewer!, id, signal),
    enabled: !!viewer && valid,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const data =
    valid &&
    !query.isError &&
    !query.isFetching &&
    viewer &&
    query.data?.[('can_' + intent) as 'can_screen' | 'can_train']
      ? query.data
      : undefined;
  return {
    active,
    data,
    loading: query.isFetching,
    retry: query.refetch,
    ref: data && { content_id: id, revision: data.revision },
  };
}
export function CommunityFormula({
  source,
  detach,
}: {
  source: ReturnType<typeof useCommunityFormula>;
  detach?: () => void;
}) {
  const navigate = useNavigate(),
    { state } = useLocation();
  const item = source.data;
  return (
    <Alert
      type={item || source.loading ? 'info' : 'warning'}
      title={
        item
          ? '社区公式 · ' + item.name
          : source.loading
            ? '正在核对社区公式'
            : '当前公式不可用，请核对公开状态和版本'
      }
      description={
        <>
          {item && (
            <>
              <div>
                {formulaProfileLabel(item.formula_profile)} · {item.formula_profile}
              </div>
              <pre
                style={{
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                  maxHeight: 200,
                  overflowY: 'auto',
                }}
              >
                {item.expression}
              </pre>
            </>
          )}
          {item && detach && (
            <Button size="small" onClick={detach}>
              复制为可编辑草稿
            </Button>
          )}
          {!item && !source.loading && <Button onClick={() => source.retry()}>重新核对</Button>}
          <Button
            type="link"
            size="small"
            onClick={() => (state?.fromCommunity ? navigate(-1) : navigate('/community?board=formula'))}
          >
            返回社区
          </Button>
        </>
      }
    />
  );
}
