import  prisma  from "@/app/lib/prisma";
import{ notFound} from "next/navigation";
export default async function ProductDetail({params}:{
  
  params: Promise<{id: string}>}) {
    const productId = Number((await params).id);
    const product = await prisma.product.findUnique({
      where:{
        id : productId
      },
      select:{
        title:true,
        price:true,
        image:true,
        description:true
      }
    })

    if (!product) {
      return notFound();
    }

  return (
     <main className="min-h-screen w-full min-w-0 max-w-6xl mx-auto flex flex-col justify-center gap-8 bg-gray-100 p-4 sm:p-6 md:flex-row md:items-center md:p-8">
     <section className="w-full min-w-0 md:flex-1">
      <div className="aspect-square w-full max-w-96 md:mx-0">
        <img
          src={product.image}
          alt={product.title}
          className="h-full w-full object-contain rounded-lg shadow-md"
        />
      </div>
     </section>
     <section className="w-full min-w-0 md:flex-1">
       <h1 className="text-3xl font-bold break-words sm:text-4xl md:text-5xl">
         {product.title}
       </h1>
       <p className="text-2xl font-semibold text-gray-600 mt-4">
         ${product.price}
       </p>
       
       <p className="text-lg text-gray-700 mt-4">
         {product.description}
       </p>

     </section>
    </main>

  );
}
