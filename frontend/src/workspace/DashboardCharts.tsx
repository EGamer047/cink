import { Box, Flex, Heading, Text } from "@chakra-ui/react";
const series=[
 ["success","Succeeded","#54dcba"],["error","Failed","#ff8497"],
 ["analyzed","Analyzed","#75b2ff"],["cancelled","Cancelled","#f7bd67"],["interrupted","Interrupted","#b299ff"]
];
type Bucket=Record<string,string|number>;
export function DashboardCharts({buckets,totals,files,skipped,weekly}:{buckets:Bucket[];totals:Record<string,number>;files:number;skipped:number;weekly:boolean}) {
 const max=Math.max(1,...buckets.map(b=>series.reduce((sum,[k])=>sum+Number(b[k]||0),0)));
 const total=series.reduce((sum,[k])=>sum+(totals[k]||0),0);
 const legend=<Flex wrap="wrap" gap="3" mt="3">{series.map(([key,label,color])=><Flex key={key} gap="1" align="center" fontSize="xs">
   <Box w="8px" h="8px" borderRadius="full" bg={color}/><Text>{label} {totals[key]||0}</Text></Flex>)}</Flex>;
 return <>
 <Box borderWidth="1px" borderColor="border" borderRadius="xl" p="5" bg="bg.panel">
  <Flex justify="space-between" align="center"><Heading size="md">Sync activity</Heading><Text fontSize="xs" color="fg.muted">{weekly?"Daily":"Every 3 hours"}</Text></Flex>
  <Flex h="160px" align="end" gap="2" mt="4" borderBottomWidth="1px" borderColor="border">
   {buckets.map((b,i)=><Flex key={i} direction="column-reverse" flex="1" h="full" justify="start" title={String(b.label)+": "+series.map(([k,l])=>l+" "+(b[k]||0)).join(", ")} aria-label={String(b.label)+": "+series.map(([k,l])=>l+" "+(b[k]||0)).join(", ")}>
    {series.map(([k,,color])=><Box key={k} bg={color} h={Number(b[k]||0)/max*100+"%"}/>)}
   </Flex>)}
  </Flex>
  <Flex gap="2" mt="1">{buckets.map((b,i)=><Text key={i} flex="1" textAlign="center" fontSize="xs" color="fg.muted">{String(b.label)}</Text>)}</Flex>{legend}
 </Box>
 <Box borderWidth="1px" borderColor="border" borderRadius="xl" p="5" bg="bg.panel">
  <Heading size="md">Run outcomes</Heading>
  <Flex h="16px" borderRadius="full" overflow="hidden" bg="bg.emphasized" mt="5">
   {series.map(([k,,color])=><Box key={k} bg={color} w={(total?(totals[k]||0)/total*100:0)+"%"}/>)}
  </Flex>{legend}
  <Flex gap="6" mt="4"><Box><Text fontWeight="bold">{files}</Text><Text fontSize="sm" color="fg.muted">Files transferred</Text></Box>
   <Box><Text fontWeight="bold">{skipped}</Text><Text fontSize="sm" color="fg.muted">Skipped files</Text></Box></Flex>
 </Box></>;
}
