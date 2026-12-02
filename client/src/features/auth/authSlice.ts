import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { authApi } from "./authApi";
import { getErrorMessage } from "@/services/api";
import { refreshSession, tokenStore } from "@/lib/axios";
import { queryClient } from "@/lib/queryClient";
import { resetOrganizations, setOrganizations } from "@/features/organizations/organizationSlice";
import type { User } from "@/types/user.types";

interface AuthState {
  user: User | null;
  status: "loading" | "authenticated" | "unauthenticated";
  /** True when a signed-in session was lost (refresh token expired/revoked) so the login page can explain why. */
  sessionExpired: boolean;
}
const initialState: AuthState = { user: null, status: "loading", sessionExpired: false };

/** Loads profile + organizations (with the caller's role in each). */
export const loadMe = createAsyncThunk("auth/loadMe", async (_: void, { dispatch }) => {
  const { organizations, ...user } = await authApi.me();
  dispatch(setOrganizations(organizations));
  return user as User;
});

/** App start: try to resume the session from the httpOnly refresh cookie. */
export const bootstrapAuth = createAsyncThunk("auth/bootstrap", async (_: void, { dispatch }) => {
  const session = await refreshSession(); // single-flight: safe under React StrictMode
  if (!session) return null;
  return dispatch(loadMe()).unwrap();
});

// rejectWithValue keeps the server's message (a plain thunk rejection would only say "Request failed with status code 401").
export const login = createAsyncThunk<User, { email: string; password: string }, { rejectValue: string }>("auth/login", async (body, { dispatch, rejectWithValue }) => {
  try {
    const s = await authApi.login(body);
    tokenStore.set(s.accessToken);
    return await dispatch(loadMe()).unwrap();
  } catch (err) { return rejectWithValue(getErrorMessage(err)); }
});

export const register = createAsyncThunk<User, { name: string; email: string; password: string }, { rejectValue: string }>("auth/register", async (body, { dispatch, rejectWithValue }) => {
  try {
    const s = await authApi.register(body);
    tokenStore.set(s.accessToken);
    return await dispatch(loadMe()).unwrap();
  } catch (err) { return rejectWithValue(getErrorMessage(err)); }
});

export const logout = createAsyncThunk("auth/logout", async (_: void, { dispatch }) => {
  try { await authApi.logout(); } catch { /* cookie is cleared best-effort */ }
  tokenStore.set(null);
  queryClient.clear();
  dispatch(resetOrganizations());
});

const slice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    /** Dispatched when a background token refresh fails. Only flags "expired" if the user was actually signed in. */
    clearSession(state) { state.sessionExpired = state.status === "authenticated"; state.user = null; state.status = "unauthenticated"; },
    dismissSessionNotice(state) { state.sessionExpired = false; },
    setUser(state, { payload }: PayloadAction<User>) { state.user = payload; },
  },
  extraReducers: (b) => {
    const ok = (state: AuthState, { payload }: PayloadAction<User | null>) => {
      state.user = payload; state.status = payload ? "authenticated" : "unauthenticated"; state.sessionExpired = false;
    };
    b.addCase(bootstrapAuth.fulfilled, ok)
      .addCase(bootstrapAuth.rejected, (s) => { s.user = null; s.status = "unauthenticated"; })
      .addCase(login.fulfilled, ok)
      .addCase(register.fulfilled, ok)
      .addCase(loadMe.fulfilled, (s, { payload }) => { s.user = payload; })
      .addCase(logout.fulfilled, (s) => { s.user = null; s.status = "unauthenticated"; s.sessionExpired = false; });
  },
});

export const { clearSession, dismissSessionNotice, setUser } = slice.actions;
export default slice.reducer;
