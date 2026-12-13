import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyNetworkInterface, getHostInterfaces } from './network-diagnostics';

test('Windows adapter descriptions classify USB tether and USB Wi-Fi correctly', () => {
  assert.equal(classifyNetworkInterface('Ethernet 7', 'UsbNcm Host Device #2'), 'usb');
  assert.equal(classifyNetworkInterface('WiFi', 'Realtek RTL8188FTV Wireless LAN 802.11n USB 2.0 Network Adapter'), 'wifi');
  assert.equal(classifyNetworkInterface('Ethernet', 'Realtek PCIe GbE Family Controller'), 'ethernet');
});

test('host interface diagnostics returns frontend-compatible normalized rows', () => {
  const result = getHostInterfaces();
  assert.ok(Array.isArray(result));
  for (const item of result) {
    assert.equal(typeof item.name, 'string');
    assert.ok(['usb', 'wifi', 'ethernet', 'virtual', 'other'].includes(item.kind));
    assert.ok(['up', 'down', 'unknown'].includes(item.status));
    assert.ok(['up', 'down', 'unknown'].includes(item.state));
    assert.ok(item.address === undefined || typeof item.address === 'string');
    assert.ok(item.ipv4 === undefined || typeof item.ipv4 === 'string');
    assert.ok(item.ipv6 === undefined || typeof item.ipv6 === 'string');
    assert.ok(item.mac === undefined || item.mac === null || typeof item.mac === 'string');
    assert.ok(item.speedMbps === undefined || item.speedMbps === null || typeof item.speedMbps === 'number');
    assert.ok(item.rxBytes === undefined || item.rxBytes === null || typeof item.rxBytes === 'number');
    assert.ok(item.txBytes === undefined || item.txBytes === null || typeof item.txBytes === 'number');
  }
});
