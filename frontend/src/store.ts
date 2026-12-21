import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { apiSlice } from "./api";
import type { ThemePreference as Theme } from "./theme";
const initialState = { theme: "dark" as Theme, notice: "" };
const uiSlice = createSlice({
  name: "ui", initialState,
  reducers: {
    setTheme(state, action: PayloadAction<Theme>) { state.theme = action.payload; },
    setNotice(state, action: PayloadAction<string>) { state.notice = action.payload; }
  }
});
export const { setTheme, setNotice } = uiSlice.actions;
export const store = configureStore({
  reducer: { ui: uiSlice.reducer, [apiSlice.reducerPath]: apiSlice.reducer },
  middleware: getDefault => getDefault().concat(apiSlice.middleware)
});
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

