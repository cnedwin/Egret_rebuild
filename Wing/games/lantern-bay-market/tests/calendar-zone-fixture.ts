// The callback runs synchronously so no other suite observes the temporary zone.
export function inCalendarZone(zone:string, check:()=>void) {
  const previous=process.env.TZ
  const originalZone=previous??Intl.DateTimeFormat().resolvedOptions().timeZone
  try {
    process.env.TZ=zone
    check()
  } finally {
    // On Windows deleting TZ alone can leave Date using the last explicit zone.
    process.env.TZ=originalZone
    if(previous===undefined) delete process.env.TZ
  }
}
