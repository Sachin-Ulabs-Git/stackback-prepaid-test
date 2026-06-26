import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

export type DrawerType = "choose_options" | "edit" | "cart" | "browse_products" | "new_subscription" | "new_bundle" | "cancel" | "reschedule";

export interface DrawerState {
  type: DrawerType;
  data: Record<string, any>;
}

interface DrawerContextValue {
  drawerState: DrawerState | null;
  openDrawer: (type: DrawerType, data?: Record<string, any>) => void;
  closeDrawer: () => void;
}

const DrawerContext = createContext<DrawerContextValue>({
  drawerState: null,
  openDrawer: () => {},
  closeDrawer: () => {},
});

export function DrawerProvider({ children }: { children: ReactNode }) {
  const [drawerState, setDrawerState] = useState<DrawerState | null>(null);

  const openDrawer = useCallback((type: DrawerType, data: Record<string, any> = {}) => {
    setDrawerState({ type, data });
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerState(null);
  }, []);

  return (
    <DrawerContext.Provider value={{ drawerState, openDrawer, closeDrawer }}>
      {children}
    </DrawerContext.Provider>
  );
}

export function useDrawer(): DrawerContextValue {
  return useContext(DrawerContext);
}
