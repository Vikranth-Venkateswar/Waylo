import type { LatLng } from '../../types/models';

/**
 * Hand-placed waypoints for the demo journeys. Coordinates are approximate
 * town locations; the builder interpolates a plausible path between them.
 * Nothing here is recorded GPS — it is all simulated demo data.
 */
export interface Waypoint {
  name: string;
  lat: number;
  lng: number;
  /** Approximate elevation in metres. */
  ele: number;
}

const wp = (name: string, lat: number, lng: number, ele: number): Waypoint => ({ name, lat, lng, ele });

export const ROUTES = {
  chennaiKodaikanal: [
    wp('Chennai', 13.0827, 80.2707, 8),
    wp('Tambaram', 12.9249, 80.1, 30),
    wp('Chengalpattu', 12.6819, 79.9888, 40),
    wp('Melmaruvathur', 12.43, 79.83, 45),
    wp('Tindivanam', 12.234, 79.65, 50),
    wp('Villupuram', 11.9401, 79.4861, 45),
    wp('Ulundurpet', 11.69, 79.29, 70),
    wp('Perambalur', 11.234, 78.88, 140),
    wp('Tiruchirappalli', 10.7905, 78.7047, 88),
    wp('Manapparai', 10.607, 78.425, 190),
    wp('Dindigul', 10.3673, 77.9803, 280),
    wp('Batlagundu', 10.165, 77.758, 320),
    wp('Ghat Road Viewpoint', 10.2, 77.63, 1050),
    wp('Perumalmalai', 10.27, 77.55, 1650),
    wp('Kodaikanal', 10.2381, 77.4892, 2133),
  ],
  bengaluruNandi: [
    wp('Bengaluru', 12.9716, 77.5946, 920),
    wp('Hebbal', 13.0358, 77.597, 900),
    wp('Yelahanka', 13.1007, 77.5963, 915),
    wp('Devanahalli', 13.2468, 77.712, 880),
    wp('Nandi Cross', 13.33, 77.7, 950),
    wp('Nandi Hills', 13.3702, 77.6835, 1478),
  ],
  ecrMahabalipuram: [
    wp('Thiruvanmiyur', 12.983, 80.2594, 6),
    wp('Neelankarai', 12.9492, 80.2547, 5),
    wp('Injambakkam', 12.9165, 80.2505, 6),
    wp('Muttukadu', 12.8256, 80.244, 4),
    wp('Kovalam', 12.787, 80.2504, 5),
    wp('Mahabalipuram', 12.6208, 80.1945, 12),
  ],
  omrLoop: [
    wp('Besant Nagar', 13.0002, 80.2668, 6),
    wp('Thiruvanmiyur', 12.983, 80.2594, 6),
    wp('Perungudi', 12.9654, 80.2461, 8),
    wp('Sholinganallur', 12.901, 80.2279, 9),
    wp('Akkarai', 12.895, 80.2512, 5),
    wp('Neelankarai', 12.9492, 80.2547, 5),
    wp('Besant Nagar', 13.0002, 80.2668, 6),
  ],
  marinaRun: [
    wp('Marina Beach', 13.05, 80.2824, 4),
    wp('Lighthouse', 13.0397, 80.2793, 5),
    wp('Santhome', 13.0336, 80.278, 6),
    wp('Foreshore Estate', 13.0245, 80.277, 5),
    wp('Santhome', 13.0336, 80.278, 6),
    wp('Marina Beach', 13.05, 80.2824, 4),
  ],
  besantRun: [
    wp('Besant Nagar Beach', 13.0002, 80.2718, 5),
    wp("Elliot's Promenade", 12.9965, 80.2725, 5),
    wp('Kalakshetra', 12.9884, 80.2655, 7),
    wp('Theosophical Society', 13.0068, 80.2665, 8),
    wp('Besant Nagar Beach', 13.0002, 80.2718, 5),
  ],
  cubbonRun: [
    wp('Cubbon Park', 12.9763, 77.5929, 915),
    wp('State Library', 12.9732, 77.5925, 917),
    wp('Bal Bhavan', 12.9772, 77.5975, 912),
    wp('Vidhana Soudha', 12.9796, 77.5907, 920),
    wp('Cubbon Park', 12.9763, 77.5929, 915),
  ],
  bengaluruMysuru: [
    wp('Bengaluru', 12.9716, 77.5946, 920),
    wp('Bidadi', 12.7975, 77.386, 760),
    wp('Ramanagara', 12.7209, 77.2799, 750),
    wp('Channapatna', 12.6518, 77.2066, 740),
    wp('Mandya', 12.5218, 76.8951, 680),
    wp('Srirangapatna', 12.4216, 76.6931, 690),
    wp('Mysuru', 12.2958, 76.6394, 760),
  ],
  coimbatoreOoty: [
    wp('Coimbatore', 11.0168, 76.9558, 410),
    wp('Mettupalayam', 11.299, 76.934, 330),
    wp('Burliyar', 11.33, 76.86, 830),
    wp('Coonoor', 11.353, 76.7959, 1850),
    wp('Ketti', 11.38, 76.74, 2090),
    wp('Ooty', 11.4102, 76.695, 2240),
  ],
  kochiMunnar: [
    wp('Kochi', 9.9312, 76.2673, 5),
    wp('Muvattupuzha', 9.989, 76.579, 20),
    wp('Kothamangalam', 10.0602, 76.635, 35),
    wp('Neriamangalam', 10.05, 76.78, 60),
    wp('Adimali', 10.014, 76.955, 620),
    wp('Munnar', 10.0889, 77.0595, 1530),
  ],
  dolphinsNoseHike: [
    wp('Vattakanal', 10.2165, 77.486, 2010),
    wp('Echo Point', 10.2128, 77.4835, 1960),
    wp("Dolphin's Nose", 10.2096, 77.4812, 1890),
    wp('Echo Point', 10.2128, 77.4835, 1960),
    wp('Vattakanal', 10.2165, 77.486, 2010),
  ],
  nandiClimb: [
    wp('Nandi Cross', 13.33, 77.7, 950),
    wp('Karahalli', 13.345, 77.695, 1010),
    wp('Hairpin 20', 13.36, 77.688, 1250),
    wp('Nandi Hills', 13.3702, 77.6835, 1478),
  ],
  pondyWalk: [
    wp('Promenade Beach', 11.934, 79.836, 3),
    wp('Gandhi Statue', 11.9316, 79.8358, 3),
    wp('French Quarter', 11.9305, 79.8325, 5),
    wp('Bharathi Park', 11.9335, 79.8338, 5),
    wp('Promenade Beach', 11.934, 79.836, 3),
  ],
  chennaiPondicherry: [
    wp('Thiruvanmiyur', 12.983, 80.2594, 6),
    wp('Muttukadu', 12.8256, 80.244, 4),
    wp('Mahabalipuram', 12.6208, 80.1945, 12),
    wp('Kalpakkam', 12.52, 80.155, 8),
    wp('Marakkanam', 12.19, 79.94, 6),
    wp('Auroville', 12.0052, 79.8107, 30),
    wp('Puducherry', 11.9416, 79.8083, 5),
  ],
} satisfies Record<string, Waypoint[]>;

export type RouteKey = keyof typeof ROUTES;

/** Towns labelled on the demo map. `rank` 1 = always shown, 3 = only when zoomed in. */
export interface Place extends LatLng {
  name: string;
  rank: 1 | 2 | 3;
}

const place = (name: string, latitude: number, longitude: number, rank: 1 | 2 | 3): Place => ({
  name,
  latitude,
  longitude,
  rank,
});

export const PLACES: Place[] = [
  place('Chennai', 13.0827, 80.2707, 1),
  place('Bengaluru', 12.9716, 77.5946, 1),
  place('Kochi', 9.9312, 76.2673, 1),
  place('Madurai', 9.9252, 78.1198, 1),
  place('Coimbatore', 11.0168, 76.9558, 1),
  place('Tiruchirappalli', 10.7905, 78.7047, 1),
  place('Mysuru', 12.2958, 76.6394, 1),
  place('Puducherry', 11.9416, 79.8083, 2),
  place('Salem', 11.6643, 78.146, 2),
  place('Vellore', 12.9165, 79.1325, 2),
  place('Dindigul', 10.3673, 77.9803, 2),
  place('Kodaikanal', 10.2381, 77.4892, 2),
  place('Ooty', 11.4102, 76.695, 2),
  place('Munnar', 10.0889, 77.0595, 2),
  place('Villupuram', 11.9401, 79.4861, 2),
  place('Thanjavur', 10.787, 79.1378, 2),
  place('Tindivanam', 12.234, 79.65, 3),
  place('Chengalpattu', 12.6819, 79.9888, 3),
  place('Mahabalipuram', 12.6208, 80.1945, 3),
  place('Ulundurpet', 11.69, 79.29, 3),
  place('Perambalur', 11.234, 78.88, 3),
  place('Batlagundu', 10.165, 77.758, 3),
  place('Nandi Hills', 13.3702, 77.6835, 3),
  place('Devanahalli', 13.2468, 77.712, 3),
  place('Ramanagara', 12.7209, 77.2799, 3),
  place('Mandya', 12.5218, 76.8951, 3),
  place('Mettupalayam', 11.299, 76.934, 3),
  place('Coonoor', 11.353, 76.7959, 3),
  place('Adimali', 10.014, 76.955, 3),
  place('Kovalam', 12.787, 80.2504, 3),
  place('Tambaram', 12.9249, 80.1, 3),
  place('Thiruvanmiyur', 12.983, 80.2594, 3),
  place('Besant Nagar', 13.0002, 80.2668, 3),
  place('Marina Beach', 13.05, 80.2824, 3),
  place('Sholinganallur', 12.901, 80.2279, 3),
  place('Cubbon Park', 12.9763, 77.5929, 3),
  place('Hebbal', 13.0358, 77.597, 3),
];

const ll = (latitude: number, longitude: number): LatLng => ({ latitude, longitude });

/** Simplified east (Bay of Bengal) and west (Arabian Sea) coastlines of South India. */
export const EAST_COAST: LatLng[] = [
  ll(15.5, 80.12),
  ll(14.6, 80.17),
  ll(13.75, 80.26),
  ll(13.25, 80.335),
  ll(13.08, 80.292),
  ll(12.98, 80.268),
  ll(12.82, 80.251),
  ll(12.62, 80.2),
  ll(12.4, 80.14),
  ll(12.15, 79.98),
  ll(11.93, 79.838),
  ll(11.6, 79.77),
  ll(11.15, 79.85),
  ll(10.77, 79.855),
  ll(10.3, 79.87),
  ll(10.28, 79.4),
  ll(9.75, 79.1),
  ll(9.28, 79.2),
  ll(9.15, 78.65),
  ll(8.75, 78.2),
  ll(8.08, 77.55),
];

export const WEST_COAST: LatLng[] = [
  ll(8.08, 77.55),
  ll(8.48, 76.92),
  ll(8.9, 76.56),
  ll(9.5, 76.32),
  ll(9.93, 76.24),
  ll(10.5, 76.05),
  ll(11.25, 75.77),
  ll(11.87, 75.36),
  ll(12.5, 74.98),
  ll(12.87, 74.83),
  ll(13.6, 74.68),
  ll(14.8, 74.1),
  ll(15.5, 73.8),
];

/** A few arterial highways drawn faintly on the demo basemap. */
export const HIGHWAYS: LatLng[][] = [
  ROUTES.chennaiKodaikanal.slice(0, 11).map((w) => ll(w.lat, w.lng)),
  [ll(10.3673, 77.9803), ll(9.9252, 78.1198), ll(8.73, 77.7), ll(8.08, 77.55)],
  [ll(13.0827, 80.2707), ll(12.9165, 79.1325), ll(12.52, 78.21), ll(12.9716, 77.5946)],
  ROUTES.bengaluruMysuru.map((w) => ll(w.lat, w.lng)),
  [ll(12.9716, 77.5946), ll(12.52, 78.21), ll(11.6643, 78.146), ll(11.0168, 76.9558), ll(10.52, 76.21), ll(9.9312, 76.2673)],
  ROUTES.chennaiPondicherry.map((w) => ll(w.lat, w.lng)),
  [ll(11.6643, 78.146), ll(10.7905, 78.7047), ll(10.787, 79.1378)],
  ROUTES.bengaluruNandi.map((w) => ll(w.lat, w.lng)),
  [ll(11.9416, 79.8083), ll(11.9401, 79.4861)],
];
