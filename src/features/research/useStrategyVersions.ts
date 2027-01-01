import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Strategy } from '@/types';
import { strategyApi } from '@/api/strategy';
import { useTokenStore } from '@/store/auth';

// undefined requests the current version. null represents an invalid parameter.
export function useStrategyVersions(sid: number, s: Strategy | undefined, selected?: number | null) {
  const uid = useTokenStore((store) => store.userId);
  const [pinned, setPinned] = useState<{ sid: number; uid: typeof uid; id: number }>();
  const directory = useQuery({
    queryKey: ['strategy-versions', sid, uid ?? undefined],
    queryFn: () => strategyApi.listVersions(sid),
    retry: false,
  });

  const list =
    directory.isError || s?.id !== sid
      ? []
      : (directory.data ?? []).filter((v) => v.strategy_id === sid && v.id > 0);
  const current = s?.current_version_id || list[0]?.id;
  const requested = selected === undefined ? current : selected;
  const known = list.find((v) => v.id === requested);
  const extraId =
    requested && !known ? requested : pinned?.sid === sid && pinned.uid === uid ? pinned.id : undefined;
  const needsLookup = !!extraId && !list.some((v) => v.id === extraId);
  const deep = useQuery({
    queryKey: ['strategy-deep', sid, uid ?? undefined, extraId],
    retry: false,
    enabled: needsLookup && directory.isSuccess && s?.id === sid,
    queryFn: async () => {
      const version = await strategyApi.getVersion(extraId!);
      return version && version.id === extraId && version.strategy_id === sid ? version : null;
    },
  });
  const extra =
    directory.isSuccess && needsLookup && deep.isSuccess && !deep.isFetching ? deep.data : undefined;
  const active = known ?? (extra && extra.id === requested ? extra : undefined);
  const versions = extra ? [...list, extra] : list;

  const loading = directory.isLoading || (!!requested && !known && deep.isFetching);
  const error = directory.error || (!!requested && !known && deep.error);

  function pin() {
    if (extra) setPinned({ sid, uid, id: extra.id });
  }
  function retry() {
    if (directory.isError) void directory.refetch();
    else void deep.refetch();
  }
  return {
    current,
    versions,
    active,
    loading,
    error,
    pin,
    retry,
    requested,
    directorySize: directory.data?.length ?? 0,
    checking: directory.isFetching || (needsLookup && deep.isFetching),
    retryPinned:
      !requested || !known || !needsLookup || !deep.isError ? undefined : () => void deep.refetch(),
  };
}
