import type { ScoreRow } from '../../db/models'
import type { SongCategory } from '../../data/categories'
import { searchSongs } from '../search/songSearch'
import { formatLevel, parseLevel, songService } from '../song/songService'

const levels = songService.songs.flatMap(song => song.charts.map(chart => chart.level))
export const minLevelLabel = formatLevel(Math.min(...levels))
export const maxLevelLabel = formatLevel(Math.max(...levels))

export interface ScoreFiltersState {
    query: string
    category: SongCategory | 'ALL'
    mode: string
    difficulty: string
    levelMin: string
    levelMax: string
}
export function createScoreFilters(): ScoreFiltersState {
    return { query: '', category: 'ALL', mode: 'ALL', difficulty: 'ALL', levelMin: '', levelMax: '' }
}
export function sanitizeLevelInput(value: string) {
    const cleaned = value.replace(/[^\d+]/g, '').replace(/^\++/, '')
    const digits = /^\d{0,2}/.exec(cleaned)?.[0] ?? ''
    const plus = cleaned.slice(digits.length).includes('+')
    if (!digits) return ''
    return plus ? `${digits}+` : digits
}
export function hasScoreFilters(filters: ScoreFiltersState) {
    return Boolean(filters.query.trim() || filters.levelMin || filters.levelMax)
        || filters.category !== 'ALL' || filters.mode !== 'ALL' || filters.difficulty !== 'ALL'
}
export function filterScores<T extends Pick<ScoreRow, 'songId' | 'category' | 'mode' | 'difficulty' | 'level'>>(items: readonly T[], filters: ScoreFiltersState) {
    if (!hasScoreFilters(filters)) return items
    const { category, mode, difficulty, query, levelMin, levelMax } = filters
    const matches = query.trim() ? new Set(searchSongs(query).map(song => song.id)) : undefined
    const min = levelMin ? parseLevel(levelMin) : -Infinity
    const max = levelMax ? parseLevel(levelMax) : Infinity
    return items.filter(score => {
        if (matches && !matches.has(score.songId)) return false
        if (category !== 'ALL' && score.category !== category) return false
        if (mode !== 'ALL' && score.mode !== mode) return false
        if (difficulty !== 'ALL' && score.difficulty !== difficulty) return false
        const level = parseLevel(score.level)
        return level >= min && level <= max
    })
}
