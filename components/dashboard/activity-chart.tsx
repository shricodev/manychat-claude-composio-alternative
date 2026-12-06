"use client"

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

export interface ChartPoint {
  date: string
  replies: number
}

// Single series: one categorical hue, validated for contrast on the light and dark surfaces.
const config = {
  replies: { label: "Replies sent", theme: { light: "#257de0", dark: "#338ced" } },
} satisfies ChartConfig

function dayLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
}

export function ActivityChart({ points }: { points: ChartPoint[] }) {
  return (
    <figure>
      <ChartContainer config={config} className="aspect-auto h-52 w-full">
        <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: -16 }} barCategoryGap="28%" accessibilityLayer>
          <CartesianGrid vertical={false} strokeDasharray="0" className="stroke-border/60" />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={24}
            tickFormatter={dayLabel}
          />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={44} tickMargin={4} />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={<ChartTooltipContent labelFormatter={(label) => dayLabel(String(label))} indicator="line" />}
          />
          <Bar dataKey="replies" fill="var(--color-replies)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ChartContainer>
      <figcaption className="sr-only">
        <table>
          <caption>Replies sent per day (UTC)</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Replies sent</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.date}>
                <th scope="row">{point.date}</th>
                <td>{point.replies}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  )
}
