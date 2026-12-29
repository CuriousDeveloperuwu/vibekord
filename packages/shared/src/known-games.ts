import type { TSharedServicePort } from './shared-services';

export type TKnownGame = {
  name: string;
  /** the first one is to join, the others are for extra connections. remote consoles are left out on purpose */
  ports: TSharedServicePort[];
  /** how the names of its programs start */
  processes?: string[];
  /** no other game uses the first port, so it is enough to recognize this one */
  hasOwnPort?: boolean;
};

const tcp = (port: number): TSharedServicePort => ({ protocol: 'tcp', port });
const udp = (port: number): TSharedServicePort => ({ protocol: 'udp', port });

/** games people host themselves, with their usual ports */
export const KNOWN_GAMES: TKnownGame[] = [
  { name: 'Minecraft', ports: [tcp(25565)], hasOwnPort: true },
  {
    name: 'Minecraft Bedrock',
    ports: [udp(19132)],
    processes: ['bedrock_server'],
    hasOwnPort: true
  },
  {
    name: 'Terraria',
    ports: [tcp(7777)],
    processes: ['TerrariaServer'],
    hasOwnPort: true
  },
  {
    name: 'Factorio',
    ports: [udp(34197)],
    processes: ['factorio'],
    hasOwnPort: true
  },
  {
    name: "Garry's Mod",
    ports: [udp(27015)],
    processes: ['gmod'],
    hasOwnPort: true
  },
  {
    name: 'Assetto Corsa',
    ports: [udp(9600), tcp(9600), tcp(8081)],
    processes: ['acServer', 'AssettoServer'],
    hasOwnPort: true
  },
  {
    name: 'Archipelago',
    ports: [tcp(38281)],
    processes: ['ArchipelagoServer'],
    hasOwnPort: true
  },
  {
    name: 'Satisfactory',
    ports: [udp(7777), tcp(7777), tcp(8888)],
    processes: ['FactoryServer', 'FactoryGame']
  },
  {
    name: 'Valheim',
    ports: [udp(2456), udp(2457)],
    processes: ['valheim_server'],
    hasOwnPort: true
  },
  {
    name: 'Palworld',
    ports: [udp(8211)],
    processes: ['PalServer'],
    hasOwnPort: true
  },
  {
    name: 'Project Zomboid',
    ports: [udp(16261), udp(16262)],
    processes: ['ProjectZomboid'],
    hasOwnPort: true
  },
  {
    name: '7 Days to Die',
    ports: [udp(26900), tcp(26900), udp(26901), udp(26902)],
    processes: ['7DaysToDie'],
    hasOwnPort: true
  },
  {
    name: 'Rust',
    ports: [udp(28015)],
    processes: ['RustDedicated'],
    hasOwnPort: true
  },
  {
    name: 'V Rising',
    ports: [udp(9876), udp(9877)],
    processes: ['VRisingServer'],
    hasOwnPort: true
  },
  {
    name: 'Enshrouded',
    ports: [udp(15637), udp(15636)],
    processes: ['enshrouded_server'],
    hasOwnPort: true
  },
  {
    name: "Don't Starve Together",
    ports: [udp(10999), udp(10998)],
    processes: ['dontstarve_dedicated_server'],
    hasOwnPort: true
  },
  {
    name: 'Starbound',
    ports: [tcp(21025)],
    processes: ['starbound_server'],
    hasOwnPort: true
  },
  {
    name: 'Stardew Valley',
    ports: [udp(24642)],
    processes: ['StardewValley', 'Stardew Valley', 'StardewModdingAPI'],
    hasOwnPort: true
  },
  {
    name: 'Vintage Story',
    ports: [tcp(42420), udp(42420)],
    processes: ['VintagestoryServer'],
    hasOwnPort: true
  },
  {
    name: 'Mindustry',
    ports: [tcp(6567), udp(6567)],
    hasOwnPort: true
  },
  {
    name: 'OpenTTD',
    ports: [tcp(3979), udp(3979)],
    processes: ['openttd'],
    hasOwnPort: true
  },
  { name: 'Necesse', ports: [udp(14159)], hasOwnPort: true },
  {
    name: 'Luanti',
    ports: [udp(30000)],
    processes: ['luanti', 'minetest'],
    hasOwnPort: true
  },
  {
    name: 'BeamMP',
    ports: [tcp(30814), udp(30814)],
    processes: ['BeamMP-Server'],
    hasOwnPort: true
  },
  {
    name: 'FiveM',
    ports: [tcp(30120), udp(30120)],
    processes: ['FXServer'],
    hasOwnPort: true
  },
  {
    name: 'Foundry Virtual Tabletop',
    ports: [tcp(30000)],
    processes: ['Foundry Virtual Tabletop', 'foundryvtt'],
    hasOwnPort: true
  },
  {
    name: 'Teeworlds',
    ports: [udp(8303)],
    processes: ['teeworlds', 'DDNet-Server'],
    hasOwnPort: true
  },
  {
    name: 'Quake III Arena',
    ports: [udp(27960)],
    processes: ['ioq3ded', 'quake3'],
    hasOwnPort: true
  },
  {
    name: 'Xonotic',
    ports: [udp(26000)],
    processes: ['xonotic'],
    hasOwnPort: true
  },
  {
    name: 'Eco',
    ports: [udp(3000), tcp(3001)],
    processes: ['EcoServer']
  },
  {
    name: 'ARK: Survival Evolved',
    ports: [udp(7777), udp(7778)],
    processes: ['ShooterGameServer']
  },
  {
    name: 'ARK: Survival Ascended',
    ports: [udp(7777)],
    processes: ['ArkAscendedServer']
  },
  { name: 'Counter-Strike 2', ports: [udp(27015)], processes: ['cs2'] },
  {
    name: 'Conan Exiles',
    ports: [udp(7777), udp(7778)],
    processes: ['ConanSandboxServer']
  },
  {
    name: 'Abiotic Factor',
    ports: [udp(7777), udp(27015)],
    processes: ['AbioticFactorServer']
  },
  {
    name: 'Killing Floor 2',
    ports: [udp(7777)],
    processes: ['KFServer', 'KFGameSteamServer']
  },
  { name: 'ASTRONEER', ports: [udp(8777)], processes: ['AstroServer'] },
  { name: 'Soulmask', ports: [udp(8777)], processes: ['WSServer'] },
  { name: 'ICARUS', ports: [udp(17777)], processes: ['IcarusServer'] },
  {
    name: 'Sons Of The Forest',
    ports: [udp(8766), udp(9700)],
    processes: ['SonsOfTheForestDS']
  },
  {
    name: 'The Forest',
    ports: [udp(8766)],
    processes: ['TheForestDedicatedServer']
  },
  {
    name: 'Unturned',
    ports: [udp(27015), udp(27016)],
    processes: ['Unturned']
  },
  {
    name: 'Space Engineers',
    ports: [udp(27016)],
    processes: ['SpaceEngineersDedicated']
  },
  { name: 'DayZ', ports: [udp(2302)], processes: ['DayZServer'] },
  {
    name: 'Arma 3',
    ports: [udp(2302), udp(2303), udp(2304), udp(2305)],
    processes: ['arma3server']
  },
  {
    name: 'Arma Reforger',
    ports: [udp(2001)],
    processes: ['ArmaReforgerServer']
  },
  { name: 'Squad', ports: [udp(7787)], processes: ['SquadGameServer'] },
  {
    name: 'Assetto Corsa Competizione',
    ports: [udp(9231), tcp(9232)],
    processes: ['accServer']
  }
];
