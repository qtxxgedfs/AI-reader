// Compatibility entry for 1.1 callers.
module.exports = {
  ...require("./src/router"),
  ...require("./src/adapters/opencli"),
};
