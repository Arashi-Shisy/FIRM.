import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ViewMemory = Map<string, unknown>;
export type Destination =
  | "contracts"
  | "finance"
  | "bank"
  | "hire"
  | "free"
  | "products"
  | "market"
  | "productMarket"
  | "capital"
  | "units"
  | "latest";
const shortcuts: Record<Destination, [number, Record<string, unknown>]> = {
  contracts: [4, { pane: 3 }],
  finance: [5, { pane: 0 }],
  bank: [5, { pane: 1, bankTab: 0 }],
  hire: [1, { peopleView: 1, peopleTab: 0 }],
  free: [1, { peopleView: 0, free: true }],
  products: [3, { range: 1, productView: 0 }],
  productMarket: [4, { pane: 0, marketScope: "all" }],
  market: [8, { pane: 0, marketTab: 0 }],
  capital: [8, { pane: 1 }],
  units: [2, { pane: 0 }],
  latest: [6, { week: undefined }],
};
const Memory = createContext<ViewMemory | null>(null);

// Shared page state for all navigation entries, including the office shortcuts.
// An explicit shortcut may update a view's filters or focus a contract.
export function selectRoute(
  pages: Map<number, ViewMemory>,
  target: number | Destination,
  contract?: number,
) {
  const [page, options] =
    typeof target === "number" ? ([target, null] as const) : shortcuts[target];
  const prior = pages.get(page);
  const memory = options || !prior ? new Map(prior) : prior;
  pages.set(page, memory);
  if (options) {
    for (const [key, value] of Object.entries(options)) memory.set(key, value);
    memory.delete("scroll");
    const list =
      target === "free"
        ? "free"
        : target === "hire"
          ? "people0"
          : target === "products"
            ? "products1"
            : null;
    if (list)
      for (const key of memory.keys())
        if (key.startsWith("list:" + list + ":")) memory.delete(key);
  }
  if (target === "productMarket" && contract != null) {
    memory.set("marketItem", contract);
    memory.set("marketScope", "all");
  }
  return {
    page,
    memory,
    contract: target === "productMarket" ? undefined : contract,
    shortcut: !!options,
  };
}

type Route = {
  page: number;
  revision: number;
  memory: ViewMemory;
  contract?: number;
};
export function useNavigation() {
  const pages = useRef(new Map<number, ViewMemory>());
  const [route, setRoute] = useState<Route>(() => ({
    page: 0,
    revision: 0,
    memory: selectRoute(pages.current, 0).memory,
  }));
  function go(target: number | Destination, contract?: number) {
    const {
      page,
      memory,
      shortcut,
      contract: focus,
    } = selectRoute(pages.current, target, contract);
    setRoute((r) => ({
      page,
      memory,
      contract: focus,
      revision: r.revision + Number(shortcut),
    }));
  }
  function home(reset = false) {
    if (reset) pages.current.clear();
    const memory = new Map<string, unknown>();
    pages.current.set(0, memory);
    setRoute((r) => ({ page: 0, revision: r.revision + 1, memory }));
  }
  return { ...route, go, home };
}

// Keep only view preferences in memory. Dialogs and unfinished forms remain local.
export function useView<T>(key: string | undefined, initial: T) {
  const memory = useContext(Memory);
  const pair = useState<T>(() =>
    key && memory?.has(key) ? (memory.get(key) as T) : initial,
  );
  const value = pair[0];
  useLayoutEffect(() => {
    if (key) memory?.set(key, value);
  }, [key, memory, value]);
  return pair;
}

export function useListScroll(key?: string) {
  const memory = useContext(Memory);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!key || !memory) return;
    const el = ref.current!;
    const point = memory.get(key) as [number, number] | undefined;
    if (point) el.scrollTo(...point);
    return () => {
      if (el.clientWidth) memory.set(key, [el.scrollLeft, el.scrollTop]);
    };
  }, [memory, key]);
  return ref;
}

export function Page({
  memory,
  page,
  children,
}: {
  memory: ViewMemory;
  page: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.scrollTop = Number(memory.get("scroll") ?? 0);
    return () => {
      memory.set("scroll", el.scrollTop);
    };
  }, [memory]);
  return (
    <Memory.Provider value={memory}>
      <div className="content" ref={ref} data-page={page}>
        {children}
      </div>
    </Memory.Provider>
  );
}
