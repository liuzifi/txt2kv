package app.text2kv.data

import java.io.ByteArrayOutputStream
import java.io.InputStream

fun InputStream.readLimited(limit: Int): ByteArray {
    val output=ByteArrayOutputStream()
    val buffer=ByteArray(16384)
    var total=0
    while(true) {
        val count=read(buffer)
        if(count<0) break
        total+=count
        require(total<=limit) {"文件超过允许大小"}
        output.write(buffer,0,count)
    }
    return output.toByteArray()
}
