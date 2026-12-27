// The planner server proxies routing to its configured GraphHopper instance.
export const routingApi = new URL('/', window.location.href).href
export const geocodingApi = ''
export const defaultTiles = 'OpenStreetMap'
export const keys = { graphhopper: '', maptiler: '', omniscale: '', thunderforest: '', kurviger: '' }
export const routingGraphLayerAllowed = false
export const externalMVTLayer = undefined
export const request = { details: ['road_class', 'road_environment', 'smoothness', 'bike_network', 'country'] }
export const profiles = undefined
export const profile_group_mapping = {}

export default {
    routingApi,
    geocodingApi,
    defaultTiles,
    keys,
    routingGraphLayerAllowed,
    externalMVTLayer,
    request,
    profiles,
    profile_group_mapping,
}
