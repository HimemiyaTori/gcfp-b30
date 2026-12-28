import type { Chart, Song } from '../song/models'
import type { ScoreHistory, ScoreRecord, ScoreRow } from '../../db/models'
import { formatLevel, getSongDisplay, songService } from '../song/songService'

export function getChartDisplay(song: Song, chart: Chart, language: 'ja' | 'en') {
    const { id: songId, ...display } = getSongDisplay(song, language)
    return {
        ...display,
        songId,
        chartId: chart.id,
        category: song.genre,
        difficulty: chart.difficulty.toUpperCase(),
        mode: chart.mode.toUpperCase(),
        level: formatLevel(chart.level),
    }
}

export function getScoreRow(record: ScoreRecord | ScoreHistory, language: 'ja' | 'en'): ScoreRow {
    const { song, chart } = songService.getChart(record.songId, record.chartId)
    return {
        ...getChartDisplay(song, chart, language),
        ...record,
        ...('importedAt' in record ? { importedAt: record.playedAt ?? record.importedAt } : {}),
        id: record.id!,
    }
}
