"use client"

import { useEffect, useState } from "react"

export default function POS() {

  const [products,setProducts] = useState([])
  const [cart,setCart] = useState([])

  useEffect(()=>{

    fetch("http://localhost:4000/products")
    .then(res=>res.json())
    .then(data=>setProducts(data))

  },[])

  const addToCart = (product:any)=>{
    setCart([...cart,product])
  }

  const total = cart.reduce((sum,item)=>sum + item.price ,0)

  return (
    <div style={{display:"flex",height:"100vh"}}>

      {/* MENU */}
      <div style={{flex:2,padding:20}}>

        <h2>Menu</h2>

        {products.map((p:any)=>(
          <button
            key={p.id}
            onClick={()=>addToCart(p)}
            style={{
              display:"block",
              marginBottom:10,
              padding:15,
              width:200
            }}
          >
            {p.name} - {p.price}฿
          </button>
        ))}

      </div>

      {/* CART */}

      <div style={{flex:1,background:"#eee",padding:20}}>

        <h2>Cart</h2>

        {cart.map((item:any,i)=>(
          <div key={i}>
            {item.name} - {item.price}
          </div>
        ))}

        <hr/>

        <h3>Total : {total} ฿</h3>

        <button style={{padding:20,width:"100%"}}>
          PAY
        </button>

      </div>

    </div>
  )
}