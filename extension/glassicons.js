// Ícones do desenho "vidro" (traço fino). Nome do tema do GNOME -> arquivo em icons/glass; o que não tem par segue o tema.
import Gio from 'gi://Gio';

const MAP = {
    'power-profile-power-saver-symbolic': 'leaf', 'weather-clear-night-symbolic': 'moon',
    'power-profile-balanced-symbolic': 'scale', 'power-profile-performance-symbolic': 'gauge',
    'weather-windy-symbolic': 'fan', 'weather-storm-symbolic': 'bolt', 'temperature-symbolic': 'temp',
    'video-display-symbolic': 'gpu', 'battery-level-80-symbolic': 'bat', 'battery-symbolic': 'bat',
    'input-gaming-symbolic': 'game', 'input-mouse-symbolic': 'mouse', 'input-touchpad-symbolic': 'pad',
    'input-keyboard-symbolic': 'kbd', 'emblem-system-symbolic': 'set', 'preferences-system-symbolic': 'set',
};
const DIR = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons').get_child('glass');
const cache = new Map();

export function gi(name) {
    const key = MAP[name];
    if (!key) return new Gio.ThemedIcon({name});
    if (!cache.has(key))
        cache.set(key, new Gio.FileIcon({file: DIR.get_child(`${key}-symbolic.svg`)}));
    return cache.get(key);
}
