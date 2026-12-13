// The preset's environment, with jsdom's JSDOM class as a global, for the tests that run a page's
// script in jsdom (`@jest-environment ./jest/jsdom-environment.js`). jsdom depends on packages that
// ship ES modules only, which Node's `require` loads but Jest's module system does not: it is
// loaded here, by Node, outside the test's modules.
const { TestEnvironment } = require("jest-expo/src/preset/nativeEnvironment.js");

class JsdomEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.JSDOM = require("jsdom").JSDOM;
  }
}

module.exports = JsdomEnvironment;
module.exports.TestEnvironment = JsdomEnvironment;
