import { readFile } from 'node:fs/promises'

const { songLibraryVersion: libraryVersion } = JSON.parse(await readFile(new URL('../src/data/metadata.json',import.meta.url),'utf8'))
export function mockHistory() {
    let rows = [], datasetEpoch = 0
    return request => {
        const path = new URL(request.url()).pathname
        if (path === '/api/sync/history') return { datasetEpoch, resetGuard:'empty', rows, count:rows.length, libraryVersion }
        if (path === '/api/history/reset') {
            rows = []
            return { datasetEpoch:++datasetEpoch }
        }
        if (path === '/api/sync/mutations') return { results:request.postDataJSON().operations.map(({row,mutationId}) => {
            rows.push(row)
            return { status:'applied', row,mutationId }
        }) }
        if (path === '/api/album/seen') return { mediaIds:[] }
    }
}
