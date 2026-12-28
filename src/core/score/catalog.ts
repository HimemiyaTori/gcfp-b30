import { getChartDisplay } from './display'
import type { ScoreRow } from '../../db/models'
import { songService } from '../song/songService'

export type UnplayedChartRow = ReturnType<typeof getChartDisplay>

export type ChartListRow = ScoreRow | UnplayedChartRow

export function isPlayedChart(row: ChartListRow): row is ScoreRow {
    return 'score' in row
}

export function listLibraryCharts(scores: readonly ScoreRow[], language: 'ja' | 'en'): ChartListRow[] {
    const played = new Map(scores.map(score => [score.chartId, score]))
    return songService.songs.flatMap(song =>
        song.charts.map(chart => played.get(chart.id) ?? getChartDisplay(song, chart, language)),
    )
}
