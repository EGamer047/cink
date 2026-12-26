import {describe,expect,it} from "vitest"
import {renderToStaticMarkup} from "react-dom/server"
import {ChakraProvider,defaultSystem} from "@chakra-ui/react"
import {JobListPages} from "./JobListPages"

describe("sync job pagination",()=>{
 it("renders the shared controls only after the job rows",()=>{
  const html=renderToStaticMarkup(<ChakraProvider value={defaultSystem}><JobListPages size={20} page={1} total={45} onSize={()=>{}} onPage={()=>{}}><div>Job rows</div></JobListPages></ChakraProvider>)
  const controls=html.match(/Page 2 of 3 · 45 records/g)||[]
  expect(controls).toHaveLength(1)
  expect(html.indexOf("Page 2 of 3")).toBeGreaterThan(html.indexOf("Job rows"))
  expect(html.lastIndexOf("Page 2 of 3")).toBeGreaterThan(html.indexOf("Job rows"))
  expect((html.match(/Records per page/g)||[])).toHaveLength(1)
 })
 it("omits controls for an empty result",()=>{
  const html=renderToStaticMarkup(<JobListPages size={20} page={0} total={0} onSize={()=>{}} onPage={()=>{}}><div>No matches</div></JobListPages>)
  expect(html).not.toContain("Records per page")
 })
 it("uses the singular record label for one result",()=>{
  const html=renderToStaticMarkup(<ChakraProvider value={defaultSystem}><JobListPages size={20} page={0} total={1} onSize={()=>{}} onPage={()=>{}}><div>One job</div></JobListPages></ChakraProvider>)
  expect(html).toContain("1 record</p>")
  expect(html).not.toContain("1 records")
 })
})
