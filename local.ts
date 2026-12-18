import { createApp } from './src/app.js'
import { fileStore } from './src/store.js'

const port = Number(process.env.PORT ?? 3000)
createApp(fileStore(process.cwd())).listen(port, () => {
  console.log('Alcovia tools listening at http://localhost:' + port)
})
