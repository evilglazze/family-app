'use strict';
module.exports = { isIP: () => 0, isIPv6: () => false, BlockList: class { addSubnet() {} addAddress() {} check() { return false; } } };
