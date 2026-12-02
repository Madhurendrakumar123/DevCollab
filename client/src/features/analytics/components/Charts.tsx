import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { STATUS_META, STATUS_ORDER } from "@/utils/constants";
import type { AnalyticsDashboard } from "../analyticsApi";

const COLORS = { TODO: "#94a3b8", IN_PROGRESS: "#3b82f6", IN_REVIEW: "#f59e0b", DONE: "#10b981" } as const;
const tooltipStyle = { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 };

export function StatusDonut({ byStatus, total }: { byStatus: AnalyticsDashboard["byStatus"]; total: number }) {
  const data = STATUS_ORDER.map((s) => ({ key: s, name: STATUS_META[s].label, value: byStatus[s] }));
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-52 w-52 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={62} outerRadius={90} paddingAngle={total ? 2 : 0} stroke="none">
              {data.map((d) => <Cell key={d.key} fill={total ? COLORS[d.key] : "hsl(var(--muted))"} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-semibold">{total}</span><span className="text-xs text-muted-foreground">issues</span></div>
      </div>
      <ul className="w-full space-y-2.5 text-sm">
        {data.map((d) => <li key={d.key} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[d.key] }} /><span className="flex-1">{d.name}</span><span className="font-medium">{d.value}</span></li>)}
      </ul>
    </div>
  );
}

export function WorkloadChart({ workload }: { workload: AnalyticsDashboard["workload"] }) {
  if (!workload.length) return <p className="py-10 text-center text-sm text-muted-foreground">No open assigned issues.</p>;
  const data = workload.slice(0, 10).map((w) => ({ name: w.name ?? "Unknown", issues: w.openIssues }));
  return (
    <div style={{ height: Math.max(180, data.length * 40) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
          <XAxis type="number" allowDecimals={false} hide />
          <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
          <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={tooltipStyle} formatter={(v) => [`${Number(v)} open`, "Workload"]} />
          <Bar dataKey="issues" fill="hsl(var(--primary))" radius={[0, 6, 6, 0]} barSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ProjectProgressChart({ projects }: { projects: { name: string; progress: number }[] }) {
  if (!projects.length) return <p className="py-10 text-center text-sm text-muted-foreground">No projects yet.</p>;
  return (
    <div style={{ height: Math.max(180, projects.length * 40) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={projects} layout="vertical" margin={{ left: 8, right: 16 }}>
          <XAxis type="number" domain={[0, 100]} hide />
          <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
          <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={tooltipStyle} formatter={(v) => [`${Number(v)}%`, "Complete"]} />
          <Bar dataKey="progress" fill="#10b981" radius={[0, 6, 6, 0]} barSize={18} background={{ fill: "hsl(var(--muted))", radius: 6 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
