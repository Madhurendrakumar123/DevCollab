import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { OrgSummary } from "@/types/user.types";
import { STORAGE_KEYS } from "@/utils/constants";

interface OrganizationState {
  organizations: OrgSummary[];
  currentOrgId: string | null;
}

const read = () => { try { return localStorage.getItem(STORAGE_KEYS.currentOrg); } catch { return null; } };
const write = (id: string | null) => { try { id ? localStorage.setItem(STORAGE_KEYS.currentOrg, id) : localStorage.removeItem(STORAGE_KEYS.currentOrg); } catch { /* ignore */ } };

const initialState: OrganizationState = { organizations: [], currentOrgId: read() };

const slice = createSlice({
  name: "organization",
  initialState,
  reducers: {
    setOrganizations(state, { payload }: PayloadAction<OrgSummary[]>) {
      state.organizations = payload;
      if (!payload.some((o) => o.id === state.currentOrgId)) {
        state.currentOrgId = payload[0]?.id ?? null;
        write(state.currentOrgId);
      }
    },
    upsertOrganization(state, { payload }: PayloadAction<OrgSummary>) {
      const i = state.organizations.findIndex((o) => o.id === payload.id);
      if (i >= 0) state.organizations[i] = payload; else state.organizations.push(payload);
    },
    removeOrganization(state, { payload }: PayloadAction<string>) {
      state.organizations = state.organizations.filter((o) => o.id !== payload);
      if (state.currentOrgId === payload) { state.currentOrgId = state.organizations[0]?.id ?? null; write(state.currentOrgId); }
    },
    setCurrentOrg(state, { payload }: PayloadAction<string>) {
      if (state.currentOrgId !== payload) { state.currentOrgId = payload; write(payload); }
    },
    resetOrganizations(state) { state.organizations = []; state.currentOrgId = null; write(null); },
  },
});

export const { setOrganizations, upsertOrganization, removeOrganization, setCurrentOrg, resetOrganizations } = slice.actions;
export default slice.reducer;
