// expo-widgets writes updatePeriodMillis="0", so Android never draws a widget again until the app is opened and
// yesterday's status would stay on the home screen. Every 30 minutes is the shortest period Android allows; it only
// redraws what is already on the phone, nothing is read from the server.
// List it before expo-widgets in app.json: these steps run in reverse order, so this one then runs after its files exist.
const { withDangerousMod } = require('expo/config-plugins')
const fs = require('fs')
const path = require('path')
module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    (config) => {
      const dir = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml')
      let changed = 0
      for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        const at = path.join(dir, file)
        const text = fs.readFileSync(at, 'utf8')
        if (!text.includes('updatePeriodMillis="0"')) continue
        fs.writeFileSync(at, text.replace('updatePeriodMillis="0"', 'updatePeriodMillis="1800000"'))
        changed++
      }
      if (!changed) throw new Error('widget-refresh: no widget file to change. Check its place in app.json and expo-widgets.')
      return config
    },
  ])
