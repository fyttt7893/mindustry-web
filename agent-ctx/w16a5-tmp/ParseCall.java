import java.io.*;
import java.nio.file.*;
import java.util.*;

/** Parses mindustry/gen/Call.class: prints the registerPackets() method's 'new XCallPacket'
 *  sequence (the Net.registerPacket order = wire packet ids 6..). */
public class ParseCall {
    public static void main(String[] args) throws Exception {
        byte[] b = Files.readAllBytes(Paths.get(args[0]));
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(b));
        int magic = in.readInt();
        if (magic != 0xCAFEBABE) throw new IllegalStateException("not a class file");
        in.readUnsignedShort(); in.readUnsignedShort();
        int cpCount = in.readUnsignedShort();
        // constant pool: index 1..cpCount-1
        String[] utf8 = new String[cpCount];
        int[] classNames = new int[cpCount]; // CONSTANT_Class -> name index
        for (int i = 1; i < cpCount; i++) {
            int tag = in.readUnsignedByte();
            switch (tag) {
                case 1: utf8[i] = in.readUTF(); break;
                case 7: classNames[i] = in.readUnsignedShort(); break; // Class
                case 9: case 10: case 11: case 12: case 17: case 18: case 19:
                    in.skipBytes(4); break;
                case 15: in.skipBytes(3); break;
                case 16: in.skipBytes(2); break;
                case 8: case 3: case 4: in.skipBytes(4); break;
                case 5: case 6: in.skipBytes(8); i++; break; // long/double take 2 slots
                default: throw new IllegalStateException("unknown cp tag " + tag + " at " + i);
            }
        }
        in.readUnsignedShort(); in.readUnsignedShort(); // access, this class
        in.readUnsignedShort(); in.readUnsignedShort(); // super
        int ifc = in.readUnsignedShort();
        for (int i = 0; i < ifc; i++) in.readUnsignedShort();
        int fields = in.readUnsignedShort();
        for (int i = 0; i < fields; i++) { skipMember(in); }
        int methods = in.readUnsignedShort();
        for (int i = 0; i < methods; i++) {
            int acc = in.readUnsignedShort();
            int nameIdx = in.readUnsignedShort();
            int descIdx = in.readUnsignedShort();
            String name = utf8[nameIdx];
            skipAttrs(in, utf8, classNames, name);
        }
        skipAttrs(in, utf8, classNames, "<clinit-dummy>");
        System.out.println("done");
    }

    static void skipMember(DataInputStream in) throws IOException {
        in.readUnsignedShort(); in.readUnsignedShort(); in.readUnsignedShort();
        skipAttrsSimple(in);
    }

    static void skipAttrsSimple(DataInputStream in) throws IOException {
        int n = in.readUnsignedShort();
        for (int i = 0; i < n; i++) {
            in.readUnsignedShort(); in.skipBytes(4);
            int len = in.readInt();
            in.skipBytes(len);
        }
    }

    static void skipAttrs(DataInputStream in, String[] utf8, int[] classNames, String methodName) throws IOException {
        int n = in.readUnsignedShort();
        for (int i = 0; i < n; i++) {
            int nameIdx = in.readUnsignedShort();
            String attrName = utf8[nameIdx];
            int len = in.readInt();
            if (attrName.equals("Code") && methodName.equals("registerPackets")) {
                parseCode(in, utf8, classNames);
            } else {
                in.skipBytes(len);
            }
        }
    }

    static void parseCode(DataInputStream in, String[] utf8, int[] classNames) throws IOException {
        in.readUnsignedShort(); in.readUnsignedShort(); // max stack, locals
        int codeLen = in.readInt();
        byte[] code = new byte[codeLen];
        in.readFully(code);
        // scan for 'new' opcode 0xbb + u2 cpool index -> class name
        List<String> order = new ArrayList<>();
        int i = 0;
        while (i < codeLen) {
            int op = code[i] & 0xff;
            if (op == 0xbb) { // new
                int idx = ((code[i+1] & 0xff) << 8) | (code[i+2] & 0xff);
                int nameIdx = classNames[idx];
                String cls = nameIdx != 0 ? utf8[nameIdx] : ("#" + idx);
                if (cls.contains("CallPacket")) order.add(cls);
            }
            i++; // simplistic linear scan: over-counting is fine, 'new' operands are data only in tableswitch/lookupswitch — unlikely here
        }
        int id = 6; // 0..5 are StreamBegin, StreamChunk, WorldStream, ConnectPacket, AssetRequirementStream, AssetStream
        for (String c : order) System.out.println((id++) + " " + c);
        // skip exception table + attrs
        int exLen = in.readUnsignedShort();
        in.skipBytes(exLen * 8);
        int an = in.readUnsignedShort();
        for (int a = 0; a < an; a++) {
            in.readUnsignedShort(); in.skipBytes(4);
            int l = in.readInt(); in.skipBytes(l);
        }
    }
}
