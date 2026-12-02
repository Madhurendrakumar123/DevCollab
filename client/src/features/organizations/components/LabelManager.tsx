import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { labelApi, useLabels } from "@/features/issues/labelApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/services/api";
import { LABEL_COLORS } from "@/utils/constants";
import { cn } from "@/lib/utils";
import type { Label } from "@/types/issue.types";

const Swatches = ({ value, onChange }: { value: string; onChange: (c: string) => void }) => (
  <div className="flex flex-wrap gap-1.5">
    {LABEL_COLORS.map((c) => <button type="button" key={c} onClick={() => onChange(c)} aria-label={`Color ${c}`} aria-pressed={value === c} className={cn("h-5 w-5 rounded-full ring-offset-2 ring-offset-background", value === c && "ring-2 ring-primary")} style={{ background: c }} />)}
  </div>
);

function LabelRow({ label, orgId }: { label: Label; orgId: string }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const done = () => { qc.invalidateQueries({ queryKey: ["labels", orgId] }); qc.invalidateQueries({ queryKey: ["issues", orgId] }); };
  const save = useMutation({ mutationFn: () => labelApi.update(orgId, label.id, { name: name.trim(), color }), onSuccess: () => { done(); setEditing(false); }, onError: (e) => toast.error(getErrorMessage(e)) });
  const del = useMutation({ mutationFn: () => labelApi.remove(orgId, label.id), onSuccess: done, onError: (e) => toast.error(getErrorMessage(e)) });

  if (editing) return (
    <li className="space-y-2 py-3">
      <div className="flex gap-2"><Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="h-8" /><Button size="icon" className="h-8 w-8" onClick={() => save.mutate()} loading={save.isPending} disabled={!name.trim()} aria-label="Save"><Check className="h-4 w-4" /></Button><Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setEditing(false); setName(label.name); setColor(label.color); }} aria-label="Cancel"><X className="h-4 w-4" /></Button></div>
      <Swatches value={color} onChange={setColor} />
    </li>
  );
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="h-3 w-3 rounded-full" style={{ background: label.color }} /><span className="flex-1 text-sm">{label.name}</span>
      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing(true)} aria-label={`Edit ${label.name}`}><Pencil className="h-3.5 w-3.5" /></Button>
      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => del.mutate()} loading={del.isPending} aria-label={`Delete ${label.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>
    </li>
  );
}

export function LabelManager({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const { data: labels = [] } = useLabels(orgId);
  const [name, setName] = useState("");
  const [color, setColor] = useState(LABEL_COLORS[0]);
  const create = useMutation({
    mutationFn: () => labelApi.create(orgId, { name: name.trim(), color }),
    onSuccess: () => { setName(""); qc.invalidateQueries({ queryKey: ["labels", orgId] }); }, onError: (e) => toast.error(getErrorMessage(e)),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); if (name.trim()) create.mutate(); };
  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-2 rounded-lg border p-3">
        <div className="flex gap-2"><Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="New label, e.g. bug" /><Button type="submit" loading={create.isPending} disabled={!name.trim()}>Add</Button></div>
        <Swatches value={color} onChange={setColor} />
      </form>
      {labels.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No labels yet.</p> : <ul className="divide-y">{labels.map((l) => <LabelRow key={l.id} label={l} orgId={orgId} />)}</ul>}
    </div>
  );
}
